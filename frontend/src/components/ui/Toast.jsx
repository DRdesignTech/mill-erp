import { motion, AnimatePresence } from 'framer-motion';
import { LuCircleCheck, LuCircleX, LuTriangleAlert, LuInfo, LuX } from 'react-icons/lu';
import { EASE_OUT } from '@/utils/motionConfig';

const STYLES = {
  success: {
    box: 'border-emerald-300 border-l-4 border-l-emerald-600 bg-emerald-50/95',
    icon: 'bg-emerald-100 text-emerald-700',
    title: 'text-emerald-950',
  },
  error: {
    box: 'border-red-300 border-l-4 border-l-red-600 bg-red-50/95',
    icon: 'bg-red-100 text-red-700',
    title: 'text-red-950',
  },
  warning: {
    box: 'border-amber-300 border-l-4 border-l-amber-600 bg-amber-50/95',
    icon: 'bg-amber-100 text-amber-700',
    title: 'text-amber-950',
  },
  info: {
    box: 'border-sky-300 border-l-4 border-l-sky-600 bg-sky-50/95',
    icon: 'bg-sky-100 text-sky-700',
    title: 'text-sky-950',
  },
};

const ICONS = {
  success: LuCircleCheck,
  error: LuCircleX,
  warning: LuTriangleAlert,
  info: LuInfo,
};

export default function Toast({ toasts = [], onDismiss, onMouseEnter, onMouseLeave }) {
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const type = t.type || 'info';
          const Icon = ICONS[type] || LuInfo;
          const theme = STYLES[type] || STYLES.info;
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 28, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              role="status"
              onMouseEnter={onMouseEnter}
              onMouseLeave={onMouseLeave}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-md backdrop-blur-xs ${theme.box}`}
            >
              <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${theme.icon}`}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="flex-1 min-w-0">
                {t.title && <p className={`text-xs font-bold ${theme.title}`}>{t.title}</p>}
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
