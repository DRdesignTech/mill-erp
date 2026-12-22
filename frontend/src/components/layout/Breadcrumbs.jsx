import { Link, useLocation, matchPath } from 'react-router';
import { LuChevronRight, LuHouse } from 'react-icons/lu';
import { ROUTE_TITLES } from '@/components/layout/navConfig';
import { ownerRouteConfigs } from '@/routes/ownerRoutes';
import { purchaseManagerRouteConfigs } from '@/routes/purchaseManagerRoutes';
import { purchaseExecutiveRouteConfigs } from '@/routes/purchaseExecutiveRoutes';
import { storeManagerRouteConfigs } from '@/routes/storeManagerRoutes';
import { salesExecutiveRouteConfigs } from '@/routes/salesExecutiveRoutes';
import { accountantRouteConfigs } from '@/routes/accountantRoutes';

const VALID_ROUTE_PATHS = [
  '/dashboard',
  '/profile',
  '/approvals',
  '/reports',
  '/reports/:type',
  '/notifications',
  '/documents',
  ...ownerRouteConfigs.map((r) => r.path),
  ...purchaseManagerRouteConfigs.map((r) => r.path),
  ...purchaseExecutiveRouteConfigs.map((r) => r.path),
  ...storeManagerRouteConfigs.map((r) => r.path),
  ...salesExecutiveRouteConfigs.map((r) => r.path),
  ...accountantRouteConfigs.map((r) => r.path),
];

function routeExists(pathname) {
  return VALID_ROUTE_PATHS.some((pattern) => Boolean(matchPath({ path: pattern, end: true }, pathname)));
}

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
        const canNavigate = !isLast && routeExists(path);
        return (
          <span key={path} className="inline-flex items-center gap-1">
            <LuChevronRight className="h-3.5 w-3.5 text-muted/60" />
            {isLast ? (
              <span className="font-medium text-main truncate max-w-[200px]">{label}</span>
            ) : canNavigate ? (
              <Link to={path} className="hover:text-main truncate max-w-[160px]">
                {label}
              </Link>
            ) : (
              <span className="text-muted/80 truncate max-w-[160px]">{label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
