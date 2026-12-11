import { LuChevronLeft, LuChevronRight, LuChevronsLeft, LuChevronsRight } from 'react-icons/lu';

/** Builds compact page numbers with ellipsis tokens when totalPages > 7. */
function getPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('left-ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('right-ellipsis');
  pages.push(total);
  return pages;
}

export default function Pagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 20],
  itemLabel = 'records',
}) {
  const startItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalItems);
  const pageNumbers = getPageNumbers(page, totalPages);

  const navBtnClass =
    'inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface text-main transition-colors hover:bg-surface-alt hover:border-accent/50 disabled:opacity-40 disabled:pointer-events-none cursor-pointer';

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-border bg-surface-alt/40 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <span className="tabular-nums-slashed">
          Showing <strong className="text-main">{startItem}–{endItem}</strong> of{' '}
          <strong className="text-main">{totalItems}</strong> {itemLabel}
        </span>

        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 border-l border-border/80 pl-3">
            <span className="text-[11px] text-muted">Rows:</span>
            <div className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5">
              {pageSizeOptions.map((opt) => {
                const active = opt === pageSize;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onPageSizeChange(opt)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums-slashed transition-colors cursor-pointer ${
                      active
                        ? 'bg-secondary text-secondary-fg font-bold'
                        : 'text-muted hover:text-main'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-1.5">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={page <= 1}
            aria-label="First page"
            className={navBtnClass}
          >
            <LuChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
            className={navBtnClass}
          >
            <LuChevronLeft className="h-3.5 w-3.5" />
          </button>

          <div className="inline-flex items-center gap-1 mx-0.5">
            {pageNumbers.map((item) =>
              typeof item === 'string' ? (
                <span key={item} className="px-1 text-xs text-muted select-none">
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => onPageChange(item)}
                  aria-current={item === page ? 'page' : undefined}
                  className={`inline-flex h-7 min-w-[28px] px-2 items-center justify-center rounded-lg border text-xs tabular-nums-slashed transition-all cursor-pointer ${
                    item === page
                      ? 'bg-primary text-primary-fg border-primary font-bold shadow-xs'
                      : 'bg-surface text-main border-border hover:bg-surface-alt hover:border-accent/50'
                  }`}
                >
                  {item}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            aria-label="Next page"
            className={navBtnClass}
          >
            <LuChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={page >= totalPages}
            aria-label="Last page"
            className={navBtnClass}
          >
            <LuChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="hidden md:inline-flex items-center rounded-md border border-border/70 bg-surface px-2 py-1 text-[11px] font-medium text-muted tabular-nums-slashed">
          Page {page} / {totalPages}
        </span>
      </div>
    </div>
  );
}
