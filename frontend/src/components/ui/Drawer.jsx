import { useEffect } from 'react';
import { LuX } from 'react-icons/lu';

export default function Drawer({ open, onClose, title, children, side = 'right', widthClass = 'w-80' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex bg-abyss/60"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {side === 'right' && <div className="flex-1" onClick={onClose} />}
      <div
        className={`${widthClass} max-w-[90vw] h-full bg-surface text-main border-border ${
          side === 'left' ? 'border-r' : 'border-l'
        } flex flex-col shadow-xl`}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-lg p-1 text-muted hover:bg-surface-alt cursor-pointer"
          >
            <LuX className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
      {side === 'left' && <div className="flex-1" onClick={onClose} />}
    </div>
  );
}
