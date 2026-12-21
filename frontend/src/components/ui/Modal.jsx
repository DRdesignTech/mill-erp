import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LuX } from 'react-icons/lu';
import { EASE_OUT } from '@/utils/motionConfig';
import { getTitleIcon, ModalFormContext } from './modalFieldPresentation';

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

export default function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }) {
  const TitleIcon = getTitleIcon(title);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-abyss/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className={`w-full ${SIZES[size] || SIZES.md} rounded-lg border border-border border-t-4 border-t-truffle bg-surface-alt text-main shadow-lg flex flex-col max-h-[90vh]`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
              <div>
                <h2 className={`text-base font-bold text-main ${TitleIcon ? 'flex items-center gap-2.5' : ''}`}>
                  {TitleIcon && (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-truffle/10 text-truffle">
                      <TitleIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                  )}
                  <span>{title}</span>
                </h2>
                {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-lg p-1 text-muted hover:bg-surface-alt hover:text-main cursor-pointer transition-colors"
              >
                <LuX className="h-4 w-4" />
              </button>
            </div>
            <ModalFormContext.Provider value>
              <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
            </ModalFormContext.Provider>
            {footer && (
              <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3 bg-surface-alt/50 rounded-b-lg">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
