type Accent = 'us' | 'uk';

const audioCache = new Map<string, HTMLAudioElement>();
const failedCache = new Map<string, number>();
const FAILED_TTL_MS = 3 * 60 * 1000;

let activeAudio: HTMLAudioElement | null = null;
let activeCancelCleanup: (() => void) | null = null;

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(1.5, Math.max(0.5, rate));
}

function buildAudioKey(word: string, accent: Accent): string {
  return `${accent}:${word.trim().toLowerCase()}`;
}

function buildAudioUrl(word: string, accent: Accent): string {
  return `/api/audio/${encodeURIComponent(word.trim())}?accent=${accent}`;
}

function pickEnglishVoice(accent: Accent): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const targetLang = accent === 'uk' ? 'en-GB' : 'en-US';
  const exact = voices.filter(
    (v) => v.lang.replace('_', '-').toLowerCase() === targetLang.toLowerCase()
  );
  const preferredNames =
    accent === 'uk'
      ? ['Daniel', 'Serena', 'Google UK English', 'Microsoft Sonia', 'Microsoft Libby']
      : ['Samantha', 'Alex', 'Google US English', 'Microsoft Aria', 'Microsoft Jenny'];

  for (const name of preferredNames) {
    const match = exact.find((v) => v.name.includes(name));
    if (match) return match;
  }
  if (exact.length > 0) return exact[0];

  const anyEnglish = voices.find((v) => v.lang.toLowerCase().startsWith('en'));
  return anyEnglish ?? null;
}

export function stopAllAudio() {
  if (activeCancelCleanup) {
    const cancel = activeCancelCleanup;
    activeCancelCleanup = null;
    cancel();
  }
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function speakText(text: string, accent: Accent = 'us', rate = 0.94): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (activeCancelCleanup === finish) {
        activeCancelCleanup = null;
      }
      resolve();
    };
    activeCancelCleanup = finish;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = accent === 'uk' ? 'en-GB' : 'en-US';
      utterance.rate = clampRate(rate);
      const voice = pickEnglishVoice(accent);
      if (voice) utterance.voice = voice;

      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}

export function preloadWordAudio(word: string, accent: Accent = 'us') {
  if (!word.trim() || typeof Audio === 'undefined') return;
  const key = buildAudioKey(word, accent);
  const failedAt = failedCache.get(key);
  if (failedAt && Date.now() - failedAt < FAILED_TTL_MS) return;
  if (audioCache.has(key)) return;

  const audio = new Audio(buildAudioUrl(word, accent));
  audio.preload = 'auto';
  audio.addEventListener(
    'error',
    () => {
      audioCache.delete(key);
      failedCache.set(key, Date.now());
    },
    { once: true }
  );

  // Keep memory footprint tidy
  if (audioCache.size > 40) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
  }
  audioCache.set(key, audio);
}

export async function playWordAudio(
  word: string,
  accent: Accent = 'us',
  rate = 1.0
): Promise<void> {
  const cleanWord = word.trim();
  if (!cleanWord) return;

  const safeRate = clampRate(rate);
  stopAllAudio();

  const key = buildAudioKey(cleanWord, accent);
  const failedAt = failedCache.get(key);
  const skipNetwork = Boolean(failedAt && Date.now() - failedAt < FAILED_TTL_MS);

  if (!skipNetwork && typeof Audio !== 'undefined') {
    try {
      let audio = audioCache.get(key);
      if (!audio) {
        audio = new Audio(buildAudioUrl(cleanWord, accent));
        audio.preload = 'auto';
        audioCache.set(key, audio);
      }

      audio.currentTime = 0;
      audio.playbackRate = safeRate;
      activeAudio = audio;

      await new Promise<void>((resolve, reject) => {
        const current = audio!;
        let settled = false;

        const cleanup = () => {
          window.clearTimeout(timer);
          current.removeEventListener('ended', onEnded);
          current.removeEventListener('error', onError);
          if (activeCancelCleanup === onCancel) {
            activeCancelCleanup = null;
          }
        };

        const onEnded = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve();
        };

        const onCancel = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve();
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('Audio load failed'));
        };

        const timer = window.setTimeout(() => {
          if (!settled && current.readyState < 2) {
            settled = true;
            cleanup();
            reject(new Error('Audio timeout'));
          }
        }, 2800);

        activeCancelCleanup = onCancel;
        current.addEventListener('ended', onEnded, { once: true });
        current.addEventListener('error', onError, { once: true });

        const playPromise = current.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
          });
        }
      });
      return;
    } catch {
      audioCache.delete(key);
      failedCache.set(key, Date.now());
    }
  }

  await speakText(cleanWord, accent, clampRate(0.92 * safeRate));
}

export async function speakExampleSentence(
  sentence: string,
  accent: Accent = 'us',
  rate = 0.93
): Promise<void> {
  stopAllAudio();
  await speakText(sentence, accent, clampRate(rate));
}
