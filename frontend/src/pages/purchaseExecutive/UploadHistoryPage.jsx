import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuUpload, LuEye, LuSlidersHorizontal, LuDownload, LuRefreshCw, LuBan, LuFileSpreadsheet, LuTrash2 } from 'react-icons/lu';
import {
  fetchImportBatchesThunk,
  downloadImportFileOriginalThunk,
  downloadImportFileErrorReportThunk,
  reprocessImportFileThunk,
  cancelImportFileThunk,
  deleteImportFileThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import { formatDateTime } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function UploadHistoryPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { canAny, isOwner } = usePermission();
  const batches = useSelector((state) => state.purchaseImports.batches);
  const loading = useSelector((state) => state.purchaseImports.loading);
  const { filters, setFilter, resetFilters } = useTableFilters({ status: 'ALL', pageSize: 10 });
  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadBatches = () => {
    dispatch(fetchImportBatchesThunk({ pageSize: 50 }));
  };

  useEffect(() => {
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const flatFiles = useMemo(() => {
    const q = filters.q.toLowerCase();
    const list = [];
    (batches || []).forEach((b) => {
      (b.files || []).forEach((f) => {
        list.push({
          ...f,
          batchId: b.id,
          batchNumber: b.batchNumber,
          uploadedByName: b.uploadedBy?.name || b.uploadedById || 'User',
          uploadedAt: b.uploadedAt || f.createdAt,
        });
      });
    });

    return list.filter((f) => {
      if (filters.status !== 'ALL' && f.status !== filters.status) return false;
      if (
        q &&
        !String(f.fileName || '').toLowerCase().includes(q) &&
        !String(f.batchNumber || '').toLowerCase().includes(q) &&
        !String(f.vendor?.name || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [batches, filters]);

  const handleDownloadOriginal = async (file) => {
    setBusyId(file.id);
    try {
      const res = await dispatch(downloadImportFileOriginalThunk(file.id)).unwrap();
      if (res?.url) window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to download original file.' }));
    } finally {
      setBusyId(null);
    }
  };

  const handleErrorReport = async (file) => {
    setBusyId(file.id);
    try {
      await dispatch(
        downloadImportFileErrorReportThunk({
          id: file.id,
          filename: `errors_${file.fileName || 'import'}.xlsx`,
        })
      ).unwrap();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to download error report.' }));
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    alignCol({
      key: 'batchNumber',
      label: 'Batch #',
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.batchNumber}</span>,
    }),
    alignCol({
      key: 'fileName',
      label: 'Uploaded File',
      render: (r) => renderTruncated(r.fileName, 'max-w-[160px] xl:max-w-[230px] font-medium'),
    }),
    alignCol({
      key: 'uploadedAt',
      label: 'Uploaded At',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDateTime(r.uploadedAt),
    }),
    alignCol({
      key: 'totalRows',
      label: 'Rows',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => r.totalRows ?? 0,
    }),
    alignCol({
      key: 'validRows',
      label: 'Valid',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-success font-medium',
      render: (r) => r.validRows ?? 0,
    }),
    alignCol({
      key: 'errorRows',
      label: 'Errors',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-danger font-medium',
      render: (r) => r.errorRows ?? 0,
    }),
    alignCol({
      key: 'importedRows',
      label: 'Imported',
      align: 'right',
      cellClassName: 'tabular-nums-slashed font-bold',
      render: (r) => r.importedRows ?? 0,
    }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> }),
    alignCol({
      key: 'actions',
      label: 'Action',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {canAny(['imports.edit', 'imports.purchases.review']) &&
            ['NEEDS_MAPPING', 'READY_FOR_REVIEW', 'FAILED'].includes(r.rawStatus) && (
              <Button
                size="xs"
                variant="outline"
                className="!h-6 !px-1.5 !text-[11px]"
                icon={LuSlidersHorizontal}
                title="Column Mapping"
                onClick={() => navigate(`/purchase-imports/${r.id}/mapping`)}
              >
                Map
              </Button>
            )}
          <Button
            size="xs"
            className="!h-6 !px-1.5 !text-[11px]"
            icon={LuEye}
            onClick={() => navigate(`/purchase-imports/${r.id}/review`)}
          >
            Review
          </Button>
          {canAny(['imports.edit', 'imports.purchases.review']) &&
            ['READY_FOR_REVIEW', 'PARTIALLY_APPROVED', 'FAILED'].includes(r.rawStatus) && (
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuRefreshCw}
                title="Reprocess"
                onClick={async () => {
                  await dispatch(reprocessImportFileThunk({ id: r.id })).unwrap();
                  loadBatches();
                }}
              />
            )}
          {canAny(['imports.edit', 'imports.purchases.review']) &&
            ['QUEUED', 'PROCESSING', 'NEEDS_MAPPING', 'READY_FOR_REVIEW'].includes(r.rawStatus) && (
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-danger"
                icon={LuBan}
                title="Cancel Import"
                onClick={async () => {
                  await dispatch(cancelImportFileThunk(r.id)).unwrap();
                  loadBatches();
                }}
              />
            )}
          {isOwner && r.rawStatus === 'CANCELLED' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-danger hover:bg-danger/10"
              icon={LuTrash2}
              title="Delete Cancelled Import (Super Admin Only)"
              onClick={() => setDeleteTarget(r)}
            />
          )}
          {canAny(['imports.view', 'imports.purchases.download']) && (
            <>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuDownload}
                loading={busyId === r.id}
                title="Download Original File"
                onClick={() => handleDownloadOriginal(r)}
              />
              {r.errorRows > 0 && (
                <Button
                  size="xs"
                  variant="ghost"
                  className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 text-warning"
                  icon={LuFileSpreadsheet}
                  loading={busyId === r.id}
                  title="Download Error Report Excel"
                  onClick={() => handleErrorReport(r)}
                />
              )}
            </>
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Excel Purchase Import History"
        subtitle="Audit log of uploaded Excel batches, extraction counts, error reports, and staged review progress"
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadBatches}>
              Refresh
            </Button>
            {canAny(['imports.create', 'imports.purchases.upload']) && (
              <Button size="sm" icon={LuUpload} onClick={() => navigate('/purchase-imports/new')}>
                Upload New Excel
              </Button>
            )}
          </div>
        }
      />

      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder="Search batch #, file name, vendor..."
        onReset={resetFilters}
      >
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All File Statuses' },
            { value: 'Needs Mapping', label: 'Needs Mapping' },
            { value: 'Ready for Review', label: 'Ready for Review' },
            { value: 'Partially Approved', label: 'Partially Approved' },
            { value: 'Completed', label: 'Completed' },
            { value: 'Failed', label: 'Failed' },
            { value: 'Cancelled', label: 'Cancelled' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={flatFiles}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[10, 20, 50]}
        alwaysShowPagination
        itemLabel="files"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) =>
          navigate(r.rawStatus === 'NEEDS_MAPPING' ? `/purchase-imports/${r.id}/mapping` : `/purchase-imports/${r.id}/review`)
        }
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        loading={deleting}
        title="Delete Cancelled Import File?"
        message={`Permanently delete "${deleteTarget?.fileName || 'this file'}" (${deleteTarget?.batchNumber || ''}) and all its staged rows? This cannot be undone.`}
        confirmLabel="Delete Permanently"
        confirmVariant="danger"
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await dispatch(deleteImportFileThunk(deleteTarget.id)).unwrap();
            setDeleteTarget(null);
            loadBatches();
          } catch (err) {
            dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to delete cancelled import file.' }));
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
