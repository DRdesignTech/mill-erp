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
      <div className="rounded-xl border border-border bg-surface p-10 text-center shadow-xs">
        <div className="flex justify-center mb-0.5">
          <svg
            viewBox="0 0 220 116"
            className="w-48 h-24 shrink-0"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Soft background cloud */}
            <path
              d="M42 104C28 96 24 72 38 56C48 44 64 44 74 32C88 16 122 14 140 30C152 40 168 38 180 50C196 66 194 94 176 104H42Z"
              fill="#EFE7DA"
              fillOpacity="0.65"
            />
            {/* Subtle leaves */}
            <path d="M56 104C44 92 40 76 48 64C58 72 62 88 56 104Z" fill="#E3D7C3" />
            <path d="M164 104C176 92 180 76 172 64C162 72 158 88 164 104Z" fill="#E3D7C3" />
            {/* Ground line */}
            <line x1="22" y1="104" x2="198" y2="104" stroke="#CBD5E1" strokeWidth="1.8" strokeLinecap="round" />

            {/* Folder / File Box Back */}
            <path
              d="M72 32C72 29.7909 73.7909 28 76 28H102L108 35H142C144.209 35 146 36.7909 146 39V98H72V32Z"
              fill="#3B6FD8"
            />
            {/* Papers inside */}
            <rect x="80" y="36" width="58" height="48" rx="3" fill="#FFFFFF" stroke="#93C5FD" strokeWidth="1.5" />
            <rect x="86" y="42" width="56" height="44" rx="3" fill="#F8FAFC" stroke="#60A5FA" strokeWidth="1.5" />
            <line x1="94" y1="52" x2="128" y2="52" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="94" y1="60" x2="120" y2="60" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />

            {/* Folder Front */}
            <path
              d="M74 52C74 49.7909 75.7909 48 78 48H146C148.209 48 150 49.7909 150 52V100C150 102.209 148.209 104 146 104H78C75.7909 104 74 102.209 74 100V52Z"
              fill="#E8F1FD"
              stroke="#3B6FD8"
              strokeWidth="2.2"
            />
            {/* Drawer handle */}
            <path d="M104 76C104 79 107 81 112 81C117 81 120 79 120 76" stroke="#60A5FA" strokeWidth="2.4" strokeLinecap="round" />

            {/* Animated Magnifying Glass */}
            <g>
              <animateTransform
                attributeName="transform"
                type="translate"
                values="-5,-3; 4,3; -2,5; -5,-3"
                dur="3.2s"
                repeatCount="indefinite"
              />
              <circle cx="134" cy="74" r="16" fill="#FFFFFF" fillOpacity="0.88" stroke="#1E3A5F" strokeWidth="3.2" />
              <line x1="145" y1="86" x2="158" y2="99" stroke="#1E3A5F" strokeWidth="4.5" strokeLinecap="round" />
            </g>

            {/* Yellow/Amber Sparkles */}
            <line x1="154" y1="22" x2="156" y2="14" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="162" y1="26" x2="169" y2="20" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="165" y1="34" x2="173" y2="33" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
        <h3 className="text-lg font-extrabold text-main tracking-tight capitalize">{emptyTitle}</h3>
        <p className="text-xs text-muted mt-1.5 max-w-md mx-auto leading-relaxed">{emptyDescription}</p>
        {emptyAction && <div className="mt-5 flex justify-center">{emptyAction}</div>}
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
