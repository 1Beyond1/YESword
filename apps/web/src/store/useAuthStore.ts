import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  DEFAULT_USER_SETTINGS,
  type AppearanceSettings,
  type UserProfile,
  type UserSettings,
} from '@yesword/shared';

export type UserSettingsPatch = Omit<Partial<UserSettings>, 'appearance'> & {
  appearance?: Partial<AppearanceSettings>;
};

interface AuthState {
  token: string | null;
  user: UserProfile | null;
  hydrated: boolean;
  setAuth: (token: string, user: UserProfile) => void;
  updateUser: (user: UserProfile) => void;
  patchSettings: (partial: UserSettingsPatch) => void;
  logout: () => void;
  setHydrated: (hydrated: boolean) => void;
}

function normalizeUserSettings(raw?: Partial<UserSettings>): UserSettings {
  return {
    ...DEFAULT_USER_SETTINGS,
    ...(raw ?? {}),
    appearance: {
      ...DEFAULT_APPEARANCE_SETTINGS,
      ...(raw?.appearance ?? {}),
    },
  };
}

function normalizeUser(user: UserProfile): UserProfile {
  return {
    ...user,
    settings: normalizeUserSettings(user.settings),
  };
}

function syncCaches(settings?: UserSettings) {
  if (!settings) return;
  try {
    if (settings.theme) {
      localStorage.setItem('yesword-theme', settings.theme);
    }
    if (settings.appearance) {
      localStorage.setItem('yesword-appearance-v1', JSON.stringify(settings.appearance));
    }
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
        const normalized = normalizeUser(user);
        syncCaches(normalized.settings);
        set({ token, user: normalized });
      },
      updateUser: (user) => {
        const normalized = normalizeUser(user);
        syncCaches(normalized.settings);
        set({ user: normalized });
      },
      patchSettings: (partial) =>
        set((state) => {
          if (!state.user) return state;
          const prevSettings = normalizeUserSettings(state.user.settings);
          const nextAppearance: AppearanceSettings = partial.appearance
            ? {
                ...prevSettings.appearance,
                ...partial.appearance,
              }
            : prevSettings.appearance;
          const nextSettings: UserSettings = {
            ...prevSettings,
            ...partial,
            appearance: nextAppearance,
          };
          syncCaches(nextSettings);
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
        if (state?.user) {
          state.updateUser(state.user);
        }
        state?.setHydrated(true);
      },
    }
  )
);
