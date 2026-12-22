import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import {
  LuPlus,
  LuLayoutGrid,
  LuList,
  LuTruck,
  LuPackageCheck,
  LuHistory,
  LuTriangleAlert,
  LuRefreshCw,
} from 'react-icons/lu';
import {
  fetchPickupsThunk,
  fetchPickupsSummaryThunk,
  fetchPickupHistoryThunk,
  markPickedUpThunk,
  markInTransitThunk,
} from '@/store/thunks/pickupThunks';
import { PICKUP_STATUSES } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const COL_OPTS = {
  cellClass: '!px-1.5 py-2 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-1.5 py-2.5 text-[13px] whitespace-nowrap',
};
const COMPACT_BADGE = '!px-1.5 !py-0.5 !text-[10px] !gap-0.5 [&>svg]:h-2.5 [&>svg]:w-2.5';
const pickupCol = (col) => alignCol(col, COL_OPTS);

const STATUS_DISPLAY_TO_API = {
  Pending: 'PENDING',
  'Picked Up': 'PICKED_UP',
  'In Transit': 'IN_TRANSIT',
  Delivered: 'DELIVERED',
  Cancelled: 'CANCELLED',
};

export default function PickupListPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  const pickups = useSelector((state) => state.pickups.pickups);
  const summary = useSelector((state) => state.pickups.summary);
  const historyByDimension = useSelector((state) => state.pickups.historyByDimension);
  const loading = useSelector((state) => state.pickups.loading);
  const saving = useSelector((state) => state.pickups.saving);

  const [viewMode, setViewMode] = useState('board'); // 'board' | 'list' | 'history'
  const [historyDimension, setHistoryDimension] = useState('person');
  const [openingNew, setOpeningNew] = useState(false);
  const { filters, setFilter, resetFilters } = useTableFilters({
    status: 'ALL',
    person: 'ALL',
    overdueOnly: 'ALL',
    varianceOnly: 'ALL',
    pageSize: 12,
  });

  const loadData = () => {
    const apiParams = { pageSize: 100 };
    if (filters.status !== 'ALL') apiParams.status = STATUS_DISPLAY_TO_API[filters.status] || filters.status;
    if (filters.overdueOnly === 'true') apiParams.overdueOnly = 'true';
    if (filters.varianceOnly === 'true') apiParams.varianceOnly = 'true';
    if (filters.q) apiParams.q = filters.q;
    dispatch(fetchPickupsThunk(apiParams));
    if (canAny(['pickups.history.view', 'pickups.view'])) {
      dispatch(fetchPickupsSummaryThunk());
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, filters.status, filters.overdueOnly, filters.varianceOnly]);

  useEffect(() => {
    if (viewMode === 'history' && can('pickups.history.view')) {
      dispatch(fetchPickupHistoryThunk({ dimension: historyDimension, params: { pageSize: 50 } }));
    }
  }, [dispatch, viewMode, historyDimension, can]);

  const pickupPeople = useMemo(
    () => [...new Set(pickups.map((p) => p.pickupPerson).filter(Boolean))],
    [pickups]
  );

  const filtered = useMemo(() => {
    const q = (filters.q || '').toLowerCase();
    return pickups.filter((p) => {
      if (filters.status !== 'ALL' && p.status !== filters.status) return false;
      if (filters.person !== 'ALL' && p.pickupPerson !== filters.person) return false;
      if (filters.overdueOnly === 'true' && !p.isOverdue) return false;
      if (filters.varianceOnly === 'true' && !p.varianceFlag) return false;
      if (
        q &&
        !(p.pickupNumber || '').toLowerCase().includes(q) &&
        !(p.pickupPerson || '').toLowerCase().includes(q) &&
        !(p.vehicleNumber || '').toLowerCase().includes(q) &&
        !(p.vendorName || '').toLowerCase().includes(q) &&
        !(p.purchaseVoucher || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [pickups, filters]);

  const advanceQuickStatus = async (e, pkp, nextStep) => {
    e.stopPropagation();
    try {
      if (nextStep === 'PICKED_UP') {
        await dispatch(markPickedUpThunk({ id: pkp.id })).unwrap();
      } else if (nextStep === 'IN_TRANSIT') {
        await dispatch(markInTransitThunk({ id: pkp.id })).unwrap();
      }
      loadData();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
    }
  };

  const columns = [
    pickupCol({
      key: 'pickupNumber',
      label: 'Pickup ID',
      render: (r) => (
        <div className="flex items-center gap-1">
          <span className="font-bold tabular-nums-slashed">{r.pickupNumber}</span>
          {r.isOverdue && <Badge status="Overdue" className={COMPACT_BADGE}>Overdue</Badge>}
        </div>
      ),
    }),
    pickupCol({
      key: 'purchaseVoucher',
      label: 'Pur Ref',
      cellClassName: 'tabular-nums-slashed',
    }),
    pickupCol({
      key: 'vendorName',
      label: 'Vendor',
      render: (r) => renderTruncated(r.vendorName || '—', 'max-w-[70px] xl:max-w-[130px]'),
    }),
    pickupCol({
      key: 'pickupPerson',
      label: 'Collected By',
      render: (r) => renderTruncated(`${r.pickupPerson || ''}${r.pickupMobile ? ` (${r.pickupMobile})` : ''}`, 'max-w-[75px] xl:max-w-[135px]'),
    }),
    pickupCol({
      key: 'vehicleNumber',
      label: 'Vehicle',
      render: (r) => renderTruncated(`${r.vehicleNumber || '—'}${r.driverName ? ` • ${r.driverName}` : ''}`, 'max-w-[75px] xl:max-w-[130px]'),
    }),
    pickupCol({
      key: 'productName',
      label: 'Items',
      render: (r) => renderTruncated(r.productName || '—', 'max-w-[70px] xl:max-w-[125px]'),
    }),
    pickupCol({
      key: 'orderedWeightKg',
      label: 'Ordered',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.orderedWeightKg || 0).toFixed(3)} KG`,
    }),
    pickupCol({
      key: 'actualWeightKg',
      label: 'Actual',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => (r.status === 'Delivered' ? `${Number(r.actualWeightKg || 0).toFixed(3)} KG` : '—'),
    }),
    pickupCol({
      key: 'diffKg',
      label: 'Diff',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) =>
        r.status === 'Delivered' ? (
          <span className={r.diffKg < 0 ? 'text-danger font-medium' : 'text-success font-medium'}>
            {r.diffKg > 0 ? `+${r.diffKg.toFixed(3)}` : r.diffKg.toFixed(3)}
            {r.varianceFlag ? ' ⚠' : ''}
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

  const historyColumnsByDim = {
    person: [
      pickupCol({ key: 'pickupPersonName', label: 'Pickup Person', render: (r) => <span className="font-bold">{r.pickupPersonName}</span> }),
      pickupCol({ key: 'pickupPersonMobile', label: 'Mobile', render: (r) => r.pickupPersonMobile || '—' }),
      pickupCol({ key: 'pickupCount', label: 'Pickups', align: 'right' }),
      pickupCol({ key: 'orderedWeightKg', label: 'Ordered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'actualWeightKg', label: 'Delivered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'varianceKg', label: 'Variance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
    ],
    vehicle: [
      pickupCol({ key: 'vehicleNumber', label: 'Vehicle #', render: (r) => <span className="font-bold">{r.vehicleNumber}</span> }),
      pickupCol({ key: 'transporter', label: 'Transporter', render: (r) => r.transporter?.name || '—' }),
      pickupCol({ key: 'pickupCount', label: 'Trips', align: 'right' }),
      pickupCol({ key: 'orderedWeightKg', label: 'Ordered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'actualWeightKg', label: 'Delivered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'varianceKg', label: 'Variance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
    ],
    vendor: [
      pickupCol({ key: 'vendor', label: 'Vendor', render: (r) => <span className="font-bold">{r.vendor?.name || r.vendorId}</span> }),
      pickupCol({ key: 'pickupCount', label: 'Pickups', align: 'right' }),
      pickupCol({ key: 'orderedWeightKg', label: 'Ordered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'actualWeightKg', label: 'Delivered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'varianceKg', label: 'Variance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
    ],
    product: [
      pickupCol({ key: 'product', label: 'Variety', render: (r) => <span className="font-bold">{r.product?.name || r.productId}</span> }),
      pickupCol({ key: 'lineCount', label: 'Pickup Lines', align: 'right' }),
      pickupCol({ key: 'orderedWeightKg', label: 'Ordered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'actualWeightKg', label: 'Delivered (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
      pickupCol({ key: 'varianceKg', label: 'Variance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
    ],
  };

  return (
    <div>
      <PageHeader
        title="Material Pickup & Transportation"
        subtitle="Track mandi collection, vehicles, weighbridge slips, variances, and stock inward receipts"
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
              {can('pickups.history.view') && (
                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs cursor-pointer ${viewMode === 'history' ? 'bg-secondary text-secondary-fg font-bold' : 'text-muted'}`}
                >
                  <LuHistory className="h-3.5 w-3.5" /> History
                </button>
              )}
            </div>
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadData}>
              Refresh
            </Button>
            {can('pickups.create') && (
              <Button
                size="sm"
                icon={LuPlus}
                loading={openingNew}
                onClick={() => {
                  setOpeningNew(true);
                  navigate('/pickups/new');
                }}
              >
                New Pickup
              </Button>
            )}
          </div>
        }
      />

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <StatCard label="Pending / In Transit" value={(summary.countsByStatus?.PENDING || 0) + (summary.countsByStatus?.PICKED_UP || 0) + (summary.countsByStatus?.IN_TRANSIT || 0)} subtext={`${summary.countsByStatus?.IN_TRANSIT || 0} currently in transit`} icon={LuTruck} tone="info" />
          <StatCard label="Delivered Pickups" value={summary.countsByStatus?.DELIVERED || 0} subtext={`${summary.countsByStatus?.CANCELLED || 0} cancelled`} icon={LuPackageCheck} tone="success" />
          <StatCard label="Overdue Deliveries" value={summary.overdueCount || 0} subtext="Expected delivery passed" icon={LuTriangleAlert} tone={summary.overdueCount > 0 ? 'danger' : 'neutral'} />
          <StatCard label="Flagged Variances" value={summary.varianceFlaggedCount || 0} subtext="Outside tolerance limit" icon={LuTriangleAlert} tone={summary.varianceFlaggedCount > 0 ? 'warning' : 'neutral'} />
        </div>
      )}

      {viewMode === 'history' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'person', label: 'By Pickup Staff' },
              { key: 'vehicle', label: 'By Vehicle' },
              { key: 'vendor', label: 'By Vendor' },
              { key: 'product', label: 'By Product' },
            ].map((d) => (
              <Button
                key={d.key}
                size="sm"
                variant={historyDimension === d.key ? 'primary' : 'outline'}
                onClick={() => setHistoryDimension(d.key)}
              >
                {d.label}
              </Button>
            ))}
          </div>
          <DataTable
            columns={historyColumnsByDim[historyDimension] || historyColumnsByDim.person}
            data={historyByDimension?.[historyDimension] || []}
            page={1}
            pageSize={15}
            alwaysShowPagination
            itemLabel="records"
            scrollClassName="overflow-x-auto"
          />
        </div>
      ) : (
        <>
          <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search pickup ID, person, vehicle, purchase..." onReset={resetFilters}>
            <Select
              value={filters.status}
              onChange={(e) => setFilter('status', e.target.value)}
              options={[{ value: 'ALL', label: 'All Statuses' }, ...PICKUP_STATUSES.map((s) => ({ value: s, label: s })), { value: 'Cancelled', label: 'Cancelled' }]}
            />
            <Select
              value={filters.person}
              onChange={(e) => setFilter('person', e.target.value)}
              options={[{ value: 'ALL', label: 'All Pickup Staff' }, ...pickupPeople.map((p) => ({ value: p, label: p }))]}
            />
            <Select
              value={filters.overdueOnly}
              onChange={(e) => setFilter('overdueOnly', e.target.value)}
              options={[{ value: 'ALL', label: 'All Timelines' }, { value: 'true', label: 'Overdue Only' }]}
            />
            <Select
              value={filters.varianceOnly}
              onChange={(e) => setFilter('varianceOnly', e.target.value)}
              options={[{ value: 'ALL', label: 'All Weights' }, { value: 'true', label: 'Variance Flagged' }]}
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
                            <div className="flex items-center gap-1">
                              {pk.isOverdue && <Badge status="Overdue" className={COMPACT_BADGE}>Overdue</Badge>}
                              <span className="text-[11px] text-muted">{formatDate(pk.pickupDate)}</span>
                            </div>
                          </div>
                          <p className="text-xs font-medium text-main truncate">
                            Assigned: {pk.pickupPerson || '—'}
                          </p>
                          <p className="text-[11px] text-muted truncate">{pk.vendorName}</p>
                          <div className="flex items-center justify-between text-[11px] text-muted pt-1 border-t border-border/50">
                            <span className="inline-flex items-center gap-1 truncate">
                              {pk.purchaseVoucher || '—'}
                              {pk.lines?.length > 0 ? ` • ${pk.lines.length} ${pk.lines.length === 1 ? 'item' : 'items'}` : ''}
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0"><LuTruck className="h-3 w-3" /> {pk.vehicleNumber || '—'}</span>
                          </div>
                          <div className="pt-1 flex justify-end gap-1">
                            {canAny(['pickups.update', 'pickups.edit']) && st === 'Pending' && (
                              <Button size="xs" variant="outline" disabled={saving} onClick={(e) => advanceQuickStatus(e, pk, 'PICKED_UP')}>
                                Mark Picked Up
                              </Button>
                            )}
                            {canAny(['pickups.update', 'pickups.edit']) && st === 'Picked Up' && (
                              <Button size="xs" variant="outline" disabled={saving} onClick={(e) => advanceQuickStatus(e, pk, 'IN_TRANSIT')}>
                                Mark In Transit
                              </Button>
                            )}
                            {can('pickups.receive') && st === 'In Transit' && (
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
        </>
      )}
    </div>
  );
}
