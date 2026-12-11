import { motion, AnimatePresence } from 'framer-motion';
import { LuCircleCheck, LuCircleX, LuTriangleAlert, LuInfo, LuX } from 'react-icons/lu';
import { EASE_OUT } from '@/utils/motionConfig';

const STYLES = {
  success: 'border-success/40 bg-surface text-success',
  error: 'border-danger/40 bg-surface text-danger',
  warning: 'border-warning/40 bg-surface text-warning',
  info: 'border-info/40 bg-surface text-info',
};

const ICONS = {
  success: LuCircleCheck,
  error: LuCircleX,
  warning: LuTriangleAlert,
  info: LuInfo,
};

export default function Toast({ toasts = [], onDismiss }) {
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const type = t.type || 'info';
          const Icon = ICONS[type] || LuInfo;
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 28, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              role="status"
              className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-md ${STYLES[type] || STYLES.info}`}
            >
              <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                {t.title && <p className="text-xs font-bold text-main">{t.title}</p>}
                <p className="text-xs text-main/90 break-words">{t.message}</p>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                aria-label="Dismiss notification"
                className="text-muted hover:text-main cursor-pointer shrink-0"
              >
                <LuX className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
