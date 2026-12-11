import { LuSearch, LuRotateCcw } from 'react-icons/lu';
import Button from '@/components/ui/Button';

export default function FilterBar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  children,
  onReset,
  actions,
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-3 mb-4">
      <div className="flex flex-wrap items-center gap-2.5">
        {onSearchChange && (
          <div className="relative flex-1 min-w-[200px]">
            <LuSearch className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted pointer-events-none" />
            <input
              type="search"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full h-9 rounded-lg border border-border bg-page/50 pl-9 pr-3 text-sm text-main placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent"
            />
          </div>
        )}
        {children}
        {onReset && (
          <Button variant="ghost" size="sm" icon={LuRotateCcw} onClick={onReset}>
            Reset
          </Button>
        )}
        {actions && <div className="flex items-center gap-2 ml-auto">{actions}</div>}
      </div>
    </div>
  );
}
