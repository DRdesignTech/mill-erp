export default function PageHeader({ title, subtitle, actions, badge, className = '' }) {
  return (
    <div className={`flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between mb-5 ${className}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold text-main tracking-tight truncate">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="text-xs sm:text-sm text-muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 lg:justify-end lg:max-w-[60%]">{actions}</div>}
    </div>
  );
}
