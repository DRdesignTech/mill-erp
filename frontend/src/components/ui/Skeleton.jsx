export default function Skeleton({ className = '', rows = 1 }) {
  if (rows > 1) {
    return (
      <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className={`h-9 w-full rounded-lg skeleton-shimmer ${className}`} />
        ))}
      </div>
    );
  }
  return <div className={`rounded-lg skeleton-shimmer ${className}`} aria-busy="true" />;
}

const CHART_BAR_HEIGHTS = ['h-24', 'h-36', 'h-48', 'h-32', 'h-28', 'h-52', 'h-16'];

function StatCardSkeleton() {
  return (
    <div className="rounded-lg border border-border bg-surface p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="h-3.5 w-28 rounded skeleton-shimmer" />
        <div className="h-7 w-7 rounded-lg skeleton-shimmer shrink-0" />
      </div>
      <div className="mt-3 h-7 w-24 rounded skeleton-shimmer" />
      <div className="mt-2 h-3 w-36 rounded skeleton-shimmer" />
    </div>
  );
}

/** Custom shimmer skeleton matching the main ERP page / dashboard layout. */
export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading page">
      {/* Breadcrumb placeholder */}
      <div className="flex items-center gap-2">
        <div className="h-3.5 w-14 rounded skeleton-shimmer" />
        <div className="h-3.5 w-24 rounded skeleton-shimmer" />
      </div>

      {/* Hero / header banner placeholder */}
      <div className="rounded-lg border border-border bg-surface p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-xs">
        <div className="space-y-2.5 flex-1">
          <div className="h-3 w-48 rounded skeleton-shimmer" />
          <div className="h-7 w-64 max-w-full rounded skeleton-shimmer" />
          <div className="h-3 w-72 max-w-full rounded skeleton-shimmer" />
        </div>
        <div className="h-12 w-60 max-w-full rounded-lg skeleton-shimmer shrink-0" />
      </div>

      {/* Primary KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>

      {/* Secondary summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-xs space-y-2.5">
            <div className="h-3 w-24 rounded skeleton-shimmer" />
            <div className="h-6 w-20 rounded skeleton-shimmer" />
            <div className="h-3 w-28 rounded skeleton-shimmer" />
          </div>
        ))}
      </div>

      {/* Chart section cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-border bg-surface shadow-xs">
          <div className="border-b border-border px-4 py-3">
            <div className="h-4 w-48 rounded skeleton-shimmer" />
          </div>
          <div className="p-4 h-64 flex items-end justify-between gap-3">
            {CHART_BAR_HEIGHTS.map((h, i) => (
              <div key={i} className="flex-1 flex items-end gap-1.5 h-full">
                <div className={`flex-1 ${h} rounded-t skeleton-shimmer`} />
                <div className="flex-1 h-28 rounded-t skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface shadow-xs">
          <div className="border-b border-border px-4 py-3">
            <div className="h-4 w-44 rounded skeleton-shimmer" />
          </div>
          <div className="p-4 h-64 flex flex-col justify-between">
            <div className="h-44 w-full rounded-lg skeleton-shimmer" />
            <div className="flex justify-center gap-6">
              <div className="h-3 w-20 rounded skeleton-shimmer" />
              <div className="h-3 w-20 rounded skeleton-shimmer" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Full-shell shimmer skeleton (sidebar + topbar + page) shown before route chunks load. */
export function AppShellSkeleton() {
  return (
    <div className="min-h-screen flex bg-page text-main" aria-busy="true" aria-label="Loading application">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-sidebar border-r border-border h-screen sticky top-0">
        <div className="flex h-14 items-center gap-2.5 border-b border-white/10 px-3 shrink-0">
          <div className="h-8 w-8 rounded-lg skeleton-shimmer-dark shrink-0" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-28 rounded skeleton-shimmer-dark" />
            <div className="h-2.5 w-20 rounded skeleton-shimmer-dark" />
          </div>
        </div>
        <div className="p-3 space-y-5 flex-1">
          {Array.from({ length: 3 }).map((_, groupIdx) => (
            <div key={groupIdx} className="space-y-2">
              <div className="h-2.5 w-20 rounded skeleton-shimmer-dark" />
              {Array.from({ length: 4 }).map((__, itemIdx) => (
                <div key={itemIdx} className="h-8 w-full rounded-lg skeleton-shimmer-dark" />
              ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 border-b border-border bg-surface px-2.5 sm:px-3.5 flex items-center justify-between gap-3">
          <div className="h-9 flex-1 max-w-md rounded-lg skeleton-shimmer" />
          <div className="flex items-center gap-2 shrink-0">
            <div className="h-9 w-28 rounded-lg skeleton-shimmer hidden sm:block" />
            <div className="h-8 w-8 rounded-lg skeleton-shimmer" />
            <div className="h-8 w-8 rounded-lg skeleton-shimmer" />
            <div className="h-9 w-36 rounded-lg skeleton-shimmer" />
          </div>
        </header>
        <main className="flex-1 px-2.5 py-3 sm:px-3.5 sm:py-4 w-full min-w-0">
          <PageSkeleton />
        </main>
      </div>
    </div>
  );
}
