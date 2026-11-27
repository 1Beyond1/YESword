import { useEffect, useState } from 'react';
import { useAuthStore } from '../store/useAuthStore';

export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'yesword-theme';

function getStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // ignore
  }
  return 'light';
}

export function resolveDark(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDom(pref: ThemePreference): boolean {
  const isDark = resolveDark(pref);
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#1A1917' : '#FAF9F5');
  }
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // ignore
  }
  return isDark;
}

const listeners = new Set<(pref: ThemePreference) => void>();
let currentPref: ThemePreference = getStoredTheme();

export function setThemePreference(pref: ThemePreference) {
  currentPref = pref;
  applyThemeToDom(pref);
  listeners.forEach((fn) => fn(pref));
}

export function useTheme() {
  const userTheme = useAuthStore((s) => s.user?.settings?.theme);
  const [pref, setPref] = useState<ThemePreference>(() => userTheme ?? currentPref);
  const [isDark, setIsDark] = useState<boolean>(() => resolveDark(userTheme ?? currentPref));

  // Sync from user settings when loaded
  useEffect(() => {
    if (userTheme && userTheme !== currentPref) {
      currentPref = userTheme;
      setPref(userTheme);
      setIsDark(applyThemeToDom(userTheme));
    }
  }, [userTheme]);

  useEffect(() => {
    const onPrefChange = (next: ThemePreference) => {
      setPref(next);
      setIsDark(applyThemeToDom(next));
    };
    listeners.add(onPrefChange);
    setIsDark(applyThemeToDom(pref));

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      if (currentPref === 'system') {
        setIsDark(applyThemeToDom('system'));
      }
    };
    mq.addEventListener('change', onSystemChange);

    return () => {
      listeners.delete(onPrefChange);
      mq.removeEventListener('change', onSystemChange);
    };
  }, [pref]);

  return {
    theme: pref,
    isDark,
    setTheme: setThemePreference,
    toggleLightDark: () => {
      const next: ThemePreference = isDark ? 'light' : 'dark';
      setThemePreference(next);
      return next;
    },
  };
}
