import { useMemo, useRef, useLayoutEffect, useEffect, useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import { motion } from 'framer-motion';
import {
  LuArrowUp,
  LuArrowDown,
  LuChevronsUpDown,
  LuDownload,
  LuInbox,
  LuTriangleAlert,
  LuRefreshCw,
} from 'react-icons/lu';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';
import Pagination from '@/components/ui/Pagination';
import { EASE_OUT } from '@/utils/motionConfig';
import { exportToCsv } from '@/utils/exportUtils';

export default function DataTable({
  columns = [],
  data = [],
  rowKey = 'id',
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your filters or create a new record.',
  emptyAction,
  sortBy,
  sortDir = 'desc',
  onSort,
  page = 1,
  pageSize = 12,
  onPageChange,
  onRowClick,
  exportFileName,
  showTotals = false,
  stickyHeader = true,
  scrollClassName = 'overflow-x-auto max-h-[65vh]',
  onPageSizeChange,
  pageSizeOptions = [5, 10, 20],
  alwaysShowPagination = false,
  itemLabel = 'records',
  className = '',
}) {
  const containerRef = useRef(null);
  const scrollRef = useRef(null);
  const tableRef = useRef(null);
  const tbodyRef = useRef(null);
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onBeforePrint = () => flushSync(() => setIsPrinting(true));
    const onAfterPrint = () => setIsPrinting(false);
    const mql = window.matchMedia ? window.matchMedia('print') : null;
    const onMediaChange = (e) => {
      if (e.matches) flushSync(() => setIsPrinting(true));
      else setIsPrinting(false);
    };
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    mql?.addEventListener?.('change', onMediaChange);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      mql?.removeEventListener?.('change', onMediaChange);
    };
  }, []);

  const sortedData = useMemo(() => {
    if (!sortBy) return data;
    const col = columns.find((c) => c.key === sortBy);
    return [...data].sort((a, b) => {
      const av = col?.sortValue ? col.sortValue(a) : a[sortBy];
      const bv = col?.sortValue ? col.sortValue(b) : b[sortBy];
      if (av === bv) return 0;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [data, columns, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedData = useMemo(() => {
    if (isPrinting) return sortedData;
    const start = (safePage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, safePage, pageSize, isPrinting]);

  const updateBonus = useCallback(() => {
    const container = containerRef.current;
    const scrollEl = scrollRef.current;
    const tableEl = tableRef.current;
    const firstRow = tbodyRef.current?.querySelector('tr');
    if (!container || !scrollEl || !tableEl || !firstRow) return;

    const truncCols = Array.from(firstRow.children).filter((td) => td.querySelector('[data-trunc="1"]')).length;
    if (truncCols === 0) {
      container.style.setProperty('--dt-bonus', '0px');
      return;
    }

    container.style.setProperty('--dt-bonus', '0px');
    tableEl.style.width = 'auto';
    const naturalWidth = tableEl.offsetWidth;
    tableEl.style.width = '';

    const slack = Math.max(0, scrollEl.clientWidth - naturalWidth - 2);
    const bonus = Math.floor(slack / truncCols);
    container.style.setProperty('--dt-bonus', `${bonus}px`);
  }, []);

  useLayoutEffect(() => {
    updateBonus();
  }, [updateBonus, columns, pagedData, loading, error]);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || typeof ResizeObserver === 'undefined') return undefined;
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateBonus);
    });
    observer.observe(scrollEl);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [updateBonus, loading, error, sortedData.length]);

  if (loading) {
    return (
      <div className="rounded-lg border border-border bg-surface p-4">
        <Skeleton rows={6} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-danger/30 bg-surface p-8 text-center">
        <LuTriangleAlert className="h-8 w-8 text-danger mx-auto mb-2" />
        <h3 className="text-sm font-bold text-main">Could not load records</h3>
        <p className="text-xs text-muted mt-1">{error}</p>
        {onRetry && (
          <Button variant="outline" size="sm" icon={LuRefreshCw} onClick={onRetry} className="mt-4">
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (sortedData.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface p-8 text-center">
        <LuInbox className="h-9 w-9 text-muted mx-auto mb-2" />
        <h3 className="text-sm font-bold text-main">{emptyTitle}</h3>
        <p className="text-xs text-muted mt-1">{emptyDescription}</p>
        {emptyAction && <div className="mt-4 flex justify-center">{emptyAction}</div>}
      </div>
    );
  }

  const exportCols = columns.filter((c) => !c.noExport && c.label);

  return (
    <div ref={containerRef} className={`w-full dt-container rounded-lg border border-border bg-surface shadow-xs overflow-hidden ${className}`}>
      {exportFileName && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 bg-surface-alt/40">
          <span className="text-xs text-muted tabular-nums-slashed">
            {isPrinting
              ? `Total ${sortedData.length} records`
              : `Showing ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, sortedData.length)} of ${sortedData.length} records`}
          </span>
          <div className="flex items-center gap-1.5 no-print">
            <Button
              variant="outline"
              size="xs"
              icon={LuDownload}
              onClick={() => exportToCsv(`${exportFileName}-excel.csv`, exportCols, sortedData, true)}
            >
              Excel
            </Button>
          </div>
        </div>
      )}

      <div ref={scrollRef} className={`dt-scroll ${scrollClassName}`}>
        <table ref={tableRef} className="w-full border-collapse text-left text-[13px]">
          <thead className={stickyHeader ? 'sticky top-0 z-10 bg-surface-alt border-b border-border' : 'bg-surface-alt border-b border-border'}>
            <tr>
              {columns.map((col) => {
                const isSorted = sortBy === col.key;
                const align = col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-3 py-2.5 text-[13px] font-bold text-main whitespace-nowrap select-none ${align} ${
                      col.sortable && onSort ? 'cursor-pointer hover:text-accent' : ''
                    } ${col.headerClassName || ''} first:!pl-3 last:!pr-3`}
                    onClick={() => col.sortable && onSort?.(col.key)}
                  >
                    <span className={`inline-flex items-center gap-1 ${col.align === 'right' ? 'flex-row-reverse' : ''}`}>
                      <span>{col.label}</span>
                      {col.sortable && onSort && (
                        isSorted ? (
                          sortDir === 'asc' ? (
                            <LuArrowUp className="h-3.5 w-3.5 text-accent" />
                          ) : (
                            <LuArrowDown className="h-3.5 w-3.5 text-accent" />
                          )
                        ) : (
                          <LuChevronsUpDown className="h-3.5 w-3.5 text-muted/60" />
                        )
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>

          <motion.tbody
            ref={tbodyRef}
            key={isPrinting ? 'print-all' : `${safePage}-${pageSize}-${sortBy || ''}-${sortDir}`}
            initial={isPrinting ? false : { opacity: 0.55 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="divide-y divide-border/70"
          >
            {pagedData.map((row) => {
              const keyVal = typeof rowKey === 'function' ? rowKey(row) : row[rowKey];
              return (
                <tr
                  key={keyVal}
                  onClick={() => onRowClick?.(row)}
                  className={`transition-colors ${
                    onRowClick ? 'cursor-pointer hover:bg-surface-alt/70' : 'hover:bg-surface-alt/40'
                  }`}
                >
                  {columns.map((col) => {
                    const align = col.align === 'right' ? 'text-right tabular-nums-slashed' : col.align === 'center' ? 'text-center' : 'text-left';
                    return (
                      <td key={col.key} className={`px-3 py-2.5 text-main ${align} ${col.cellClassName || ''} first:!pl-3 last:!pr-3`}>
                        {col.render ? col.render(row) : row[col.key] ?? '—'}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </motion.tbody>

          {showTotals && (
            <tfoot className="bg-surface-alt/80 border-t-2 border-border font-bold">
              <tr>
                {columns.map((col, idx) => {
                  const align = col.align === 'right' ? 'text-right tabular-nums-slashed' : 'text-left';
                  return (
                    <td key={col.key} className={`px-3 py-2 text-[13px] text-main whitespace-nowrap ${align} ${col.cellClassName || ''} first:!pl-3 last:!pr-3`}>
                      {idx === 0 && !col.footer ? 'Total' : col.footer ? col.footer(sortedData) : ''}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {(totalPages > 1 || alwaysShowPagination) && onPageChange && (
        <div className="no-print">
          <Pagination
            page={safePage}
            pageSize={pageSize}
            totalItems={sortedData.length}
            totalPages={totalPages}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageSizeOptions={pageSizeOptions}
            itemLabel={itemLabel}
          />
        </div>
      )}
    </div>
  );
}
