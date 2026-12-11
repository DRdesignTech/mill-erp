const DEFAULT_CELL = '!px-1.5 py-2.5 text-[13px] whitespace-nowrap align-middle';
const DEFAULT_HEAD = '!px-1.5 py-2.5 text-[13px] whitespace-nowrap';

export const COMPACT_BADGE = '!px-1.5 !py-0.5 !text-[11px] !gap-1 [&>svg]:h-3 [&>svg]:w-3';

export const COMPACT_COL_OPTS = {
  cellClass: '!px-1 py-2 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-1 py-2.5 text-[13px] whitespace-nowrap',
};

/** Applies consistent single-line alignment and compact padding to a DataTable column config. */
export function alignCol(col, { cellClass = DEFAULT_CELL, headClass = DEFAULT_HEAD } = {}) {
  return {
    ...col,
    headerClassName: `${headClass} ${col.headerClassName || ''}`.trim(),
    cellClassName: `${cellClass} ${col.cellClassName || ''}`.trim(),
  };
}

/** Renders text on a single truncated line with a full-text hover tooltip that expands with DataTable width. */
export function renderTruncated(text, widthClass = 'max-w-[120px] xl:max-w-[200px]') {
  const value = text || '—';
  const baseMatch = widthClass.match(/(?:^|\s)max-w-\[(\d+)px\]/);
  const basePx = baseMatch ? Number(baseMatch[1]) : 120;
  return (
    <span
      title={value}
      data-trunc="1"
      style={{ '--trunc-base': `${basePx}px` }}
      className={`dt-trunc block ${widthClass} truncate`}
    >
      {value}
    </span>
  );
}
