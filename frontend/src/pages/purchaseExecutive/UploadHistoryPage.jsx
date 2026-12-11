import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuUpload, LuDownload, LuEye } from 'react-icons/lu';
import { formatDateTime } from '@/utils/formatters';
import { downloadTextFile } from '@/utils/exportUtils';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { UPLOAD_STATUSES } from '@/utils/constants';

export default function UploadHistoryPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const imports = useSelector((state) => state.purchases.excelImports);
  const users = useSelector((state) => state.admin.users);
  const { filters, setFilter, resetFilters } = useTableFilters({ status: 'ALL', pageSize: 5 });

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return imports
      .map((imp) => {
        const total = imp.rows?.length || 0;
        const ok = (imp.rows || []).filter((r) => r.status === 'Approved' || r.status === 'Valid').length;
        const fail = (imp.rows || []).filter((r) => r.status === 'Error' || r.status === 'Duplicate' || r.status === 'Rejected').length;
        return {
          ...imp,
          uploaderName: users.find((u) => u.id === imp.uploadedBy)?.name || imp.uploadedBy,
          totalRows: total,
          successRows: ok,
          failedRows: fail,
        };
      })
      .filter((r) => {
        if (filters.status !== 'ALL' && r.status !== filters.status) return false;
        if (q && !r.fileName.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [imports, users, filters]);

  const downloadOriginalSim = (imp) => {
    const header = (imp.headers || ['Date', 'Vendor', 'Product', 'Qty', 'Rate', 'Net']).join(',');
    const body = (imp.rows || [])
      .map((r) => [r.purchaseDate, r.vendorName, r.productName, r.quantity, r.rate, r.netAmount].join(','))
      .join('\n');
    downloadTextFile(imp.fileName.replace(/\.xlsx?$/i, '.csv'), `${header}\n${body}`);
  };

  const columns = [
    alignCol({
      key: 'fileName',
      label: 'Excel File',
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.fileName, 'max-w-[115px] xl:max-w-[220px]')}</span>,
    }),
    alignCol({
      key: 'uploaderName',
      label: 'Uploaded By',
      render: (r) => renderTruncated(r.uploaderName, 'max-w-[85px] xl:max-w-[150px]'),
    }),
    alignCol({
      key: 'uploadedAt',
      label: 'Uploaded At',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDateTime(r.uploadedAt),
    }),
    alignCol({ key: 'totalRows', label: 'Processed', align: 'right', cellClassName: 'tabular-nums-slashed' }),
    alignCol({ key: 'successRows', label: 'Success', align: 'right', cellClassName: 'tabular-nums-slashed text-success font-medium' }),
    alignCol({ key: 'failedRows', label: 'Err/Dup', align: 'right', cellClassName: 'tabular-nums-slashed text-danger font-medium' }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
    alignCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {r.status !== 'Failed' && r.status !== 'Processing' && (
            <Button
              size="xs"
              variant="outline"
              className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuEye}
              onClick={() => navigate(r.status === 'Needs Mapping' ? `/purchase-imports/${r.id}/mapping` : `/purchase-imports/${r.id}/review`)}
            >
              {r.status === 'Needs Mapping' ? 'Map' : 'Review'}
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            className="!px-1.5 !h-6 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuDownload}
            onClick={() => downloadOriginalSim(r)}
            aria-label="Download file"
          />
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Excel Upload History"
        subtitle="Track uploaded vendor spreadsheets, extraction results, and approval statuses"
        actions={
          can('imports.create') && (
            <Button size="sm" icon={LuUpload} onClick={() => navigate('/purchase-imports/new')}>
              Upload Excel
            </Button>
          )
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search file name..." onReset={resetFilters}>
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[{ value: 'ALL', label: 'All Status' }, ...UPLOAD_STATUSES.map((s) => ({ value: s, label: s }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[5, 8, 12, 20]}
        alwaysShowPagination
        itemLabel="uploads"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-upload-history"
      />
    </div>
  );
}
