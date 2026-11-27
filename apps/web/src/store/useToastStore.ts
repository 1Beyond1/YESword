import { create } from 'zustand';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  toasts: ToastItem[];
  push: (message: string, tone?: ToastTone, durationMs?: number) => void;
  dismiss: (id: string) => void;
}

let toastSeq = 0;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (message, tone = 'neutral', durationMs = 2800) => {
    const id = `toast-${++toastSeq}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-2), { id, message, tone }],
    }));
    window.setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, durationMs);
  },
  dismiss: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export const toast = {
  info: (msg: string) => useToastStore.getState().push(msg, 'neutral'),
  success: (msg: string) => useToastStore.getState().push(msg, 'success'),
  warning: (msg: string) => useToastStore.getState().push(msg, 'warning'),
  error: (msg: string) => useToastStore.getState().push(msg, 'error', 3600),
};
