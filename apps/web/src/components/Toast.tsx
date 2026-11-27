import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, AlertCircle, Info, X } from 'lucide-react';
import { useToastStore, type ToastTone } from '../store/useToastStore';

const TONE_STYLES: Record<ToastTone, { dot: string; icon: React.ReactNode }> = {
  neutral: {
    dot: 'text-[var(--accent)]',
    icon: <Info className="w-4 h-4" />,
  },
  success: {
    dot: 'text-[var(--sage)]',
    icon: <Check className="w-4 h-4" />,
  },
  warning: {
    dot: 'text-[var(--ochre)]',
    icon: <AlertCircle className="w-4 h-4" />,
  },
  error: {
    dot: 'text-[var(--clay)]',
    icon: <AlertCircle className="w-4 h-4" />,
  },
};

export const ToastContainer: React.FC = () => {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div
      className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 flex flex-col gap-2 pointer-events-none max-w-[calc(100vw-2rem)] sm:max-w-sm"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => {
          const style = TONE_STYLES[item.tone];
          return (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="pointer-events-auto paper-card-elevated rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-sm text-[var(--ink-primary)]"
            >
              <span className={style.dot}>{style.icon}</span>
              <span className="flex-1 leading-snug">{item.message}</span>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors p-0.5 rounded"
                aria-label="关闭提示"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
