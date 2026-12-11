import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuLayoutGrid, LuList, LuTruck, LuPhone, LuPackageCheck } from 'react-icons/lu';
import { vendorsSelectors } from '@/store/slices/mastersSlice';
import { updatePickupRecord } from '@/store/slices/pickupsSlice';
import { PICKUP_STATUSES } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const COL_OPTS = {
  cellClass: '!px-1 py-2 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-1 py-2.5 text-[13px] whitespace-nowrap',
};
const COMPACT_BADGE = '!px-1 !py-0.5 !text-[10px] !gap-0.5 [&>svg]:h-2.5 [&>svg]:w-2.5';
const pickupCol = (col) => alignCol(col, COL_OPTS);

export default function PickupListPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can } = usePermission();
  const pickups = useSelector((state) => state.pickups.pickups);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const [viewMode, setViewMode] = useState('board'); // 'board' | 'list'
  const { filters, setFilter, resetFilters } = useTableFilters({ status: 'ALL', person: 'ALL', pageSize: 8 });

  const pickupPeople = useMemo(() => [...new Set(pickups.map((p) => p.pickupPerson).filter(Boolean))], [pickups]);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return pickups
      .map((p) => ({
        ...p,
        vendorName: vendorsMap[p.vendorId]?.name || p.vendorId,
        diffKg: p.status === 'Delivered' ? Math.round((p.actualWeightKg - p.orderedWeightKg) * 1000) / 1000 : 0,
      }))
      .filter((p) => {
        if (filters.status !== 'ALL' && p.status !== filters.status) return false;
        if (filters.person !== 'ALL' && p.pickupPerson !== filters.person) return false;
        if (
          q &&
          !p.pickupNumber.toLowerCase().includes(q) &&
          !p.pickupPerson.toLowerCase().includes(q) &&
          !p.vehicleNumber.toLowerCase().includes(q) &&
          !p.vendorName.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [pickups, vendorsMap, filters]);

  const advanceQuickStatus = (e, pkp, nextStatus) => {
    e.stopPropagation();
    dispatch(updatePickupRecord({ id: pkp.id, status: nextStatus }));
    dispatch(pushToast({ type: 'info', message: `${pkp.pickupNumber} moved to ${nextStatus}.` }));
  };

  const columns = [
    pickupCol({
      key: 'pickupNumber',
      label: 'Pickup ID',
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.pickupNumber}</span>,
    }),
    pickupCol({
      key: 'purchaseVoucher',
      label: 'Pur Ref',
      cellClassName: 'tabular-nums-slashed',
    }),
    pickupCol({
      key: 'vendorName',
      label: 'Vendor',
      render: (r) => renderTruncated(r.vendorName, 'max-w-[60px] xl:max-w-[125px] 2xl:max-w-[165px]'),
    }),
    pickupCol({
      key: 'pickupPerson',
      label: 'Collected By',
      render: (r) => renderTruncated(`${r.pickupPerson} (${r.pickupMobile})`, 'max-w-[66px] xl:max-w-[130px] 2xl:max-w-[175px]'),
    }),
    pickupCol({
      key: 'vehicleNumber',
      label: 'Vehicle',
      render: (r) => renderTruncated(`${r.vehicleNumber} • ${r.driverName}`, 'max-w-[64px] xl:max-w-[125px] 2xl:max-w-[165px]'),
    }),
    pickupCol({
      key: 'productName',
      label: 'Product',
      render: (r) => renderTruncated(r.productName, 'max-w-[60px] xl:max-w-[120px] 2xl:max-w-[165px]'),
    }),
    pickupCol({
      key: 'orderedWeightKg',
      label: 'Ordered',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${r.orderedWeightKg.toFixed(1)} KG`,
    }),
    pickupCol({
      key: 'actualWeightKg',
      label: 'Actual',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => (r.status === 'Delivered' ? `${r.actualWeightKg.toFixed(1)} KG` : '—'),
    }),
    pickupCol({
      key: 'diffKg',
      label: 'Diff',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) =>
        r.status === 'Delivered' ? (
          <span className={r.diffKg < 0 ? 'text-danger' : 'text-success'}>
            {r.diffKg > 0 ? `+${r.diffKg.toFixed(1)}` : r.diffKg.toFixed(1)}
          </span>
        ) : (
          '—'
        ),
    }),
    pickupCol({
      key: 'status',
      label: 'Status',
      render: (r) => <Badge status={r.status} className={COMPACT_BADGE} />,
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Material Pickup & Transportation"
        subtitle="Track who collected grain from the market, vehicle/driver details, weighbridge slips, and delivery"
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer ${viewMode === 'board' ? 'bg-secondary text-secondary-fg font-bold' : 'text-muted'}`}
              >
                <LuLayoutGrid className="h-3.5 w-3.5" /> Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer ${viewMode === 'list' ? 'bg-secondary text-secondary-fg font-bold' : 'text-muted'}`}
              >
                <LuList className="h-3.5 w-3.5" /> List
              </button>
            </div>
            {can('pickups.create') && (
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/pickups/new')}>
                New Pickup
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search pickup ID, person, vehicle..." onReset={resetFilters}>
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[{ value: 'ALL', label: 'All Statuses' }, ...PICKUP_STATUSES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          value={filters.person}
          onChange={(e) => setFilter('person', e.target.value)}
          options={[{ value: 'ALL', label: 'All Pickup Staff' }, ...pickupPeople.map((p) => ({ value: p, label: p }))]}
        />
      </FilterBar>

      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {PICKUP_STATUSES.map((st) => {
            const items = filtered.filter((p) => p.status === st);
            return (
              <div key={st} className="rounded-lg border border-border bg-surface-alt/40 p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <Badge status={st} />
                  <span className="text-xs font-bold text-muted tabular-nums-slashed">{items.length}</span>
                </div>
                <div className="space-y-2.5 max-h-[65vh] overflow-y-auto overscroll-contain scrollbar-transparent">
                  {items.map((pk) => (
                    <div
                      key={pk.id}
                      onClick={() => navigate(`/pickups/${pk.id}`)}
                      className="rounded-lg border border-border bg-surface p-3 shadow-xs hover:border-accent cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-main tabular-nums-slashed">{pk.pickupNumber}</span>
                        <span className="text-[11px] text-muted">{formatDate(pk.pickupDate)}</span>
                      </div>
                      <p className="text-xs font-medium text-main truncate">{pk.productName}</p>
                      <p className="text-[11px] text-muted truncate">{pk.vendorName}</p>
                      <div className="flex items-center justify-between text-[11px] text-muted pt-1 border-t border-border/50">
                        <span className="inline-flex items-center gap-1 truncate"><LuPhone className="h-3 w-3" /> {pk.pickupPerson}</span>
                        <span className="inline-flex items-center gap-1 shrink-0"><LuTruck className="h-3 w-3" /> {pk.vehicleNumber}</span>
                      </div>
                      {can('pickups.edit') && st !== 'Delivered' && (
                        <div className="pt-1 flex justify-end">
                          {st === 'Pending' && (
                            <Button size="xs" variant="outline" onClick={(e) => advanceQuickStatus(e, pk, 'Picked Up')}>
                              Mark Picked Up
                            </Button>
                          )}
                          {st === 'Picked Up' && (
                            <Button size="xs" variant="outline" onClick={(e) => advanceQuickStatus(e, pk, 'In Transit')}>
                              Mark In Transit
                            </Button>
                          )}
                          {st === 'In Transit' && (
                            <Button
                              size="xs"
                              icon={LuPackageCheck}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/pickups/${pk.id}`);
                              }}
                            >
                              Deliver &amp; Weigh
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {items.length === 0 && <p className="text-xs text-muted text-center py-4">No pickups</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          pageSizeOptions={[8, 12, 20, 50]}
          alwaysShowPagination
          itemLabel="pickups"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => navigate(`/pickups/${r.id}`)}
          exportFileName="mill-erp-pickups"
        />
      )}
    </div>
  );
}
