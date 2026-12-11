import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuEye, LuExternalLink } from 'react-icons/lu';
import { selectAllDocuments } from '@/store/selectors/erpSelectors';
import { DOCUMENT_TYPES } from '@/utils/constants';
import { formatDate, formatBytes } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { openDocumentInNewTab } from '@/utils/documentViewer';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

export default function DocumentsPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const docs = useSelector(selectAllDocuments);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ docType: 'ALL', pageSize: 12 });

  const visibleDocs = useMemo(() => {
    const q = filters.q.toLowerCase();
    return docs.filter((d) => {
      if (d.sensitive && !can('documents.financial')) return false;
      if (filters.docType !== 'ALL' && d.docType !== filters.docType) return false;
      if (q && !d.fileName.toLowerCase().includes(q) && !d.reference.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [docs, filters, can]);

  const docCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    docCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    docCol({ key: 'docType', label: 'Document Type', sortable: true, render: (r) => renderTruncated(r.docType, 'max-w-[95px] xl:max-w-[140px]') }),
    docCol({
      key: 'fileName',
      label: 'File Name',
      sortable: true,
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.fileName, 'max-w-[140px] xl:max-w-[240px] 2xl:max-w-[320px]')}</span>,
    }),
    docCol({
      key: 'reference',
      label: 'Linked Voucher',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => renderTruncated(r.reference, 'max-w-[115px] xl:max-w-[185px] 2xl:max-w-[230px]'),
    }),
    docCol({ key: 'size', label: 'Size', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatBytes(r.size) }),
    docCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      headerClassName: '!pl-3',
      cellClassName: '!pl-3',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {r.dataUrl && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuEye}
              onClick={() => openDocumentInNewTab({ dataUrl: r.dataUrl, fileName: r.fileName, size: r.size })}
              aria-label="Open document in new tab"
              title="Open in new tab"
            />
          )}
          <Button
            size="xs"
            variant="outline"
            className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuExternalLink}
            onClick={() => navigate(r.route)}
          >
            Open Record
          </Button>
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Document & Attachment Centre"
        subtitle="Centralized repository of vendor bills, Excel sheets, payment screenshots, weighbridge slips, invoices & bank statements"
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search file name or voucher #..." onReset={resetFilters}>
        <Select
          value={filters.docType}
          onChange={(e) => setFilter('docType', e.target.value)}
          options={[{ value: 'ALL', label: 'All Document Types' }, ...DOCUMENT_TYPES.map((t) => ({ value: t, label: t }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={visibleDocs}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="documents"
        scrollClassName="overflow-x-auto"
      />
    </div>
  );
}
