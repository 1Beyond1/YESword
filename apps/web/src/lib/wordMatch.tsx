import React from 'react';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTargetWordRegex(targetWord: string): RegExp | null {
  const clean = targetWord.trim();
  if (!clean) return null;

  // Handle multi-word phrases verbatim first
  if (clean.includes(' ')) {
    return new RegExp(`(${escapeRegExp(clean)})`, 'gi');
  }

  // Stem-aware matching for inflections (e.g., abandon -> abandoned/abandoning, study -> studied, make -> making)
  const lower = clean.toLowerCase();
  const stems = new Set<string>([lower]);
  if (lower.length >= 4 && lower.endsWith('e')) {
    stems.add(lower.slice(0, -1));
  }
  if (lower.length >= 4 && lower.endsWith('y')) {
    stems.add(`${lower.slice(0, -1)}i`);
  }
  if (lower.length >= 4 && /[^aeiou][aeiou][bdgmnprt]$/.test(lower)) {
    stems.add(`${lower}${lower[lower.length - 1]}`);
  }

  const pattern = Array.from(stems)
    .map((s) => escapeRegExp(s))
    .join('|');

  return new RegExp(`\\b((?:${pattern})(?:s|es|ed|d|ing|er|est|ly|al|tion|sion|ment|ness)?)\\b`, 'gi');
}

/**
 * Highlights occurrences of the target word (including common English inflections)
 * with a subtle Claude-style warm terracotta underline.
 */
export function renderHighlightedSentence(
  sentence: string,
  targetWord: string
): React.ReactNode {
  const regex = buildTargetWordRegex(targetWord);
  if (!regex) return sentence;

  const parts = sentence.split(regex);
  if (parts.length <= 1) return sentence;

  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      return (
        <mark
          key={idx}
          className="bg-[var(--accent-soft)] text-[var(--ink-primary)] rounded-[3px] px-1 py-0.5 font-medium underline decoration-[var(--accent)]/70 decoration-[1.5px] underline-offset-[3px]"
        >
          {part}
        </mark>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Masks the target word in a context sentence for Spelling Mode.
 */
export function renderMaskedSentence(
  sentence: string,
  targetWord: string,
  revealed = false
): React.ReactNode {
  if (revealed) {
    return renderHighlightedSentence(sentence, targetWord);
  }
  const regex = buildTargetWordRegex(targetWord);
  if (!regex) return sentence;

  const parts = sentence.split(regex);
  if (parts.length <= 1) return sentence;

  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      return (
        <span
          key={idx}
          className="inline-block mx-0.5 px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num text-[0.9em] tracking-widest border-b border-[var(--accent)]/50"
        >
          {'_'.repeat(Math.min(Math.max(targetWord.length, 4), 10))}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Strips duplicated leading part-of-speech prefix(es) from meaningZh when pos is already shown separately.
 * e.g. pos="vt&vi.", meaningZh="vt&vi. (使)倾斜；n. 倾斜" -> "(使)倾斜；n. 倾斜"
 * e.g. pos="n.", meaningZh="n. n. 记号" -> "记号"
 */
export function stripLeadingPos(meaningZh: string, pos?: string): string {
  const trimmed = meaningZh.trim();
  if (!trimmed || !pos) return trimmed;
  const genericLeadingPos =
    /^(?:(?:vt&vi|vi&vt|v\/n|n\/v|vt|vi|v|n|adj|adv|prep|conj|pron|num|int|interj|art|aux|pl|abbr|a|ad)\.\s*)+/i;
  const stripped = trimmed.replace(genericLeadingPos, '').trim();
  return stripped || trimmed;
}
