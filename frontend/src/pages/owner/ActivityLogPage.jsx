import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useTableFilters } from '@/hooks/useTableFilters';
import { formatDateTime } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Badge from '@/components/ui/Badge';

export default function ActivityLogPage() {
  const logs = useSelector((state) => state.admin.activityLogs);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ module: 'ALL', sortBy: 'timestamp', sortDir: 'desc', pageSize: 12 });

  const modules = useMemo(() => [...new Set(logs.map((l) => l.module))].sort(), [logs]);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return logs.filter((l) => {
      if (filters.module !== 'ALL' && l.module !== filters.module) return false;
      if (q && !l.details.toLowerCase().includes(q) && !l.userName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, filters]);

  const actCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    actCol({ key: 'timestamp', label: 'Date & Time (IST)', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDateTime(r.timestamp) }),
    actCol({
      key: 'userName',
      label: 'User',
      sortable: true,
      render: (r) => <span className="font-medium">{renderTruncated(`${r.userName} (${r.roleCode})`, 'max-w-[130px] xl:max-w-[195px] 2xl:max-w-[230px]')}</span>,
    }),
    actCol({
      key: 'module',
      label: 'Module',
      sortable: true,
      render: (r) => renderTruncated(r.module, 'max-w-[100px] xl:max-w-[145px]'),
    }),
    actCol({
      key: 'action',
      label: 'Action',
      render: (r) => (
        <Badge status={r.action === 'Cancelled' || r.action === 'Rejected' ? 'Cancelled' : 'Approved'} className={COMPACT_BADGE}>
          {r.action}
        </Badge>
      ),
    }),
    actCol({
      key: 'details',
      label: 'Activity Details',
      render: (r) => renderTruncated(r.details, 'max-w-[215px] lg:max-w-[235px] xl:max-w-[400px] 2xl:max-w-[560px]'),
    }),
  ];

  return (
    <div>
      <PageHeader title="Activity & Audit Log" subtitle="Immutable audit trail of creates, edits, approvals, rejections, and cancellations" />
      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search user or details..." onReset={resetFilters}>
        <Select
          value={filters.module}
          onChange={(e) => setFilter('module', e.target.value)}
          options={[{ value: 'ALL', label: 'All Modules' }, ...modules.map((m) => ({ value: m, label: m }))]}
        />
      </FilterBar>
      <DataTable
        columns={columns}
        data={filtered}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="logs"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-activity-log"
      />
    </div>
  );
}
