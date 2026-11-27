import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UserProfile, UserSettings } from '@yesword/shared';

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  hydrated: boolean;
  setAuth: (token: string, user: UserProfile) => void;
  updateUser: (user: UserProfile) => void;
  patchSettings: (partial: Partial<UserSettings>) => void;
  logout: () => void;
  setHydrated: (hydrated: boolean) => void;
}

function syncThemeCache(theme?: 'light' | 'dark' | 'system') {
  if (!theme) return;
  try {
    localStorage.setItem('yesword-theme', theme);
  } catch {
    // ignore storage errors
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      hydrated: false,
      setAuth: (token, user) => {
        syncThemeCache(user.settings?.theme);
        set({ token, user });
      },
      updateUser: (user) => {
        syncThemeCache(user.settings?.theme);
        set({ user });
      },
      patchSettings: (partial) =>
        set((state) => {
          if (!state.user) return state;
          const nextSettings: UserSettings = {
            ...state.user.settings,
            ...partial,
          };
          syncThemeCache(nextSettings.theme);
          return {
            user: {
              ...state.user,
              settings: nextSettings,
            },
          };
        }),
      logout: () => {
        try {
          localStorage.removeItem('yesword-pending-reviews-v1');
        } catch {
          // ignore
        }
        set({ token: null, user: null });
      },
      setHydrated: (hydrated) => set({ hydrated }),
    }),
    {
      name: 'yesword-auth-v1',
      partialize: (state) => ({
        token: state.token,
        user: state.user,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true);
      },
    }
  )
);
