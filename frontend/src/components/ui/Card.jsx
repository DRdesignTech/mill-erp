export default function Card({ title, subtitle, action, children, className = '', bodyClassName = 'p-4' }) {
  return (
    <section className={`rounded-lg border border-border bg-surface shadow-xs transition-shadow duration-200 hover:shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-bold text-main truncate">{title}</h3>}
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
