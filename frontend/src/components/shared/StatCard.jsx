import { Link } from 'react-router';
import { LuArrowUpRight } from 'react-icons/lu';
import { AnimatedNumber } from '@/components/ui/Motion';

const ACCENT_MAP = {
  default: 'border-l-4 border-l-blue/75 dark:border-l-oatmeal/75 border-border',
  success: 'border-l-4 border-l-success border-border',
  warning: 'border-l-4 border-l-warning border-border',
  danger: 'border-l-4 border-l-danger border-border',
  info: 'border-l-4 border-l-info border-border',
};

export default function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  to,
  tone = 'default',
  className = '',
}) {
  const inner = (
    <div
      className={`h-full rounded-lg border bg-surface p-4 shadow-xs transition-[border-color,box-shadow] duration-200 hover:shadow-sm flex flex-col justify-between ${
        ACCENT_MAP[tone] || ACCENT_MAP.default
      } ${to ? 'hover:border-accent/60 cursor-pointer group' : ''} ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-muted leading-snug">{label}</span>
        {Icon && (
          <span className="rounded-lg bg-surface-alt p-1.5 text-muted transition-colors duration-200 group-hover:text-accent shrink-0">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <p className="text-lg sm:text-xl xl:text-2xl font-bold font-heading-strict text-main tabular-nums-slashed truncate">
          <AnimatedNumber value={value} />
        </p>
        {to && (
          <LuArrowUpRight
            className="h-4 w-4 text-muted transition-colors duration-200 group-hover:text-accent shrink-0"
            aria-hidden="true"
          />
        )}
      </div>
      {subtext && <p className="mt-1 text-xs text-muted truncate">{subtext}</p>}
    </div>
  );

  return to ? (
    <Link to={to} className="block h-full focus-visible:outline-2 focus-visible:outline-accent rounded-lg">
      {inner}
    </Link>
  ) : (
    inner
  );
}
