import { useState, useEffect, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuEye, LuDownload, LuExternalLink, LuRefreshCw } from 'react-icons/lu';
import { insightService } from '@/services/insightService';
import { formatDate, formatBytes } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

const M8_DOCUMENT_CATEGORIES = [
  'VENDOR_BILL',
  'EXCEL_SHEET',
  'PAYMENT_SCREENSHOT',
  'RECEIPT_VOUCHER',
  'PAYMENT_VOUCHER',
  'SALES_INVOICE',
  'WEIGHBRIDGE_SLIP',
  'TRANSPORT_DOCUMENT',
  'BANK_STATEMENT',
  'OTHER',
];

function resolveEntityRoute(d) {
  const t = String(d?.linkedType || '').toUpperCase();
  if (t === 'PURCHASE') return `/purchases/${d.linkedId}`;
  if (t === 'SALES_INVOICE') return `/sales/invoices/${d.linkedId}`;
  if (t === 'RECEIPT') return `/receipts/${d.linkedId}`;
  if (t === 'PAYMENT') return '/payments';
  if (t === 'EXPENSE') return '/expenses';
  if (t === 'PICKUP') return `/pickups/${d.linkedId}`;
  if (t === 'PURCHASE_IMPORT') return `/purchase-imports/${d.linkedId}`;
  if (t === 'BANK_STATEMENT') return `/bank/reconcile/${d.linkedId}`;
  return null;
}

export default function DocumentsPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can } = usePermission();
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ docType: 'ALL', pageSize: 12 });

  const [docs, setDocs] = useState([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const params = { pageSize: 100 };
      if (filters.docType !== 'ALL') params.category = filters.docType;
      if (filters.q) params.q = filters.q;
      const res = await insightService.listDocuments(params);
      setDocs(res.items || []);
      setTotalBytes(res.meta?.totalBytes || 0);
      if (can('documents.summary.view')) {
        insightService.getDocumentsSummary().then(setSummary).catch(() => {});
      }
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load documents.' }));
    } finally {
      setLoading(false);
    }
  }, [filters.docType, filters.q, can, dispatch]);

  useEffect(() => {
    let active = true;
    const params = { pageSize: 100 };
    if (filters.docType !== 'ALL') params.category = filters.docType;
    if (filters.q) params.q = filters.q;
    insightService
      .listDocuments(params)
      .then((res) => {
        if (!active) return;
        setDocs(res.items || []);
        setTotalBytes(res.meta?.totalBytes || 0);
      })
      .catch((err) => {
        if (active) dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load documents.' }));
      });
    if (can('documents.summary.view')) {
      insightService.getDocumentsSummary().then((s) => active && setSummary(s)).catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [filters.docType, filters.q, can, dispatch]);

  const handleOpen = async (doc, mode = 'preview') => {
    try {
      const res = mode === 'preview'
        ? await insightService.previewDocument(doc.documentId)
        : await insightService.downloadDocument(doc.documentId);
      if (res?.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Unable to access document.' }));
    }
  };

  const docCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    docCol({ key: 'uploadedAt', label: 'Uploaded', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.uploadedAt) }),
    docCol({ key: 'category', label: 'Document Type', sortable: true, render: (r) => renderTruncated(r.category, 'max-w-[110px] xl:max-w-[155px]') }),
    docCol({
      key: 'fileName',
      label: 'File Name',
      sortable: true,
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.fileName, 'max-w-[150px] xl:max-w-[240px]')}</span>,
    }),
    docCol({
      key: 'linkedNumber',
      label: 'Linked Voucher',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => renderTruncated(r.linkedNumber || r.linkedType || '—', 'max-w-[120px] xl:max-w-[180px]'),
    }),
    docCol({
      key: 'partyName',
      label: 'Party / Bank',
      render: (r) => renderTruncated(r.partyName || '—', 'max-w-[110px] xl:max-w-[160px]'),
    }),
    docCol({ key: 'sizeBytes', label: 'Size', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatBytes(r.sizeBytes || 0) }),
    docCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => {
        const route = resolveEntityRoute(r);
        return (
          <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuEye}
              onClick={() => handleOpen(r, 'preview')}
              title="Preview"
            />
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuDownload}
              onClick={() => handleOpen(r, 'download')}
              title="Download"
            />
            {route && (
              <Button
                size="xs"
                variant="outline"
                className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuExternalLink}
                onClick={() => navigate(route)}
              >
                Open
              </Button>
            )}
          </div>
        );
      },
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Document & Attachment Centre"
        subtitle={`Unified repository (${docs.length} visible • ${formatBytes(totalBytes)} total${summary ? ` • ${summary.totalCount} company-wide` : ''})`}
        actions={
          <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadDocuments}>
            Refresh
          </Button>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search file name, voucher #, or party..." onReset={resetFilters}>
        <Select
          value={filters.docType}
          onChange={(e) => setFilter('docType', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Document Types' },
            ...M8_DOCUMENT_CATEGORIES.map((t) => ({ value: t, label: t })),
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={docs}
        loading={loading}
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
