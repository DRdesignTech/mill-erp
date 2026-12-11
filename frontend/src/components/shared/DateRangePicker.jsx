export default function DateRangePicker({ fromDate = '', toDate = '', onFromChange, onToChange, label, compact = false }) {
  const inputClass = compact
    ? 'h-7 rounded-md border border-border/80 bg-surface px-2 text-[11px] text-main focus:outline-none focus:ring-2 focus:ring-accent/40'
    : 'h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-main focus:outline-none focus:ring-2 focus:ring-accent/40';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {label && <span className="text-xs font-medium text-muted">{label}</span>}
      <div className={compact ? 'flex items-center gap-1' : 'flex items-center gap-1.5'}>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => onFromChange?.(e.target.value)}
          aria-label="From date"
          className={inputClass}
        />
        <span className={compact ? 'text-[11px] text-muted' : 'text-xs text-muted'}>to</span>
        <input
          type="date"
          value={toDate}
          onChange={(e) => onToChange?.(e.target.value)}
          aria-label="To date"
          className={inputClass}
        />
      </div>
    </div>
  );
}
