import { Link, useLocation } from 'react-router';
import { LuChevronRight, LuHouse } from 'react-icons/lu';
import { ROUTE_TITLES } from '@/components/layout/navConfig';

export default function Breadcrumbs() {
  const { pathname } = useLocation();
  const segments = pathname.split('/').filter(Boolean);
  if (!segments.length) return null;

  return (
    <nav aria-label="Breadcrumb" className="no-print mb-3 flex flex-wrap items-center gap-1 text-xs text-muted">
      <Link to="/dashboard" className="inline-flex items-center gap-1 hover:text-main">
        <LuHouse className="h-3.5 w-3.5" />
        <span>Home</span>
      </Link>
      {segments.map((seg, idx) => {
        const path = '/' + segments.slice(0, idx + 1).join('/');
        const isLast = idx === segments.length - 1;
        const label = ROUTE_TITLES[seg] || decodeURIComponent(seg);
        return (
          <span key={path} className="inline-flex items-center gap-1">
            <LuChevronRight className="h-3.5 w-3.5 text-muted/60" />
            {isLast ? (
              <span className="font-medium text-main truncate max-w-[200px]">{label}</span>
            ) : (
              <Link to={path} className="hover:text-main truncate max-w-[160px]">
                {label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
