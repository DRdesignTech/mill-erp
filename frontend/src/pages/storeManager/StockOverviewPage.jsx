import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import {
  LuPackage,
  LuTriangleAlert,
  LuArrowRightLeft,
  LuShieldCheck,
  LuRefreshCw,
  LuSlidersHorizontal,
  LuCheck,
} from 'react-icons/lu';
import {
  warehousesSelectors,
  productsSelectors,
  fetchWarehousesThunk,
  fetchProductsThunk,
} from '@/store/slices/mastersSlice';
import { fetchProductCategoriesThunk } from '@/store/thunks/masterThunks';
import {
  fetchStockOverviewThunk,
  fetchStockByWarehouseThunk,
  fetchProductStockDetailThunk,
  verifyStockBalancesThunk,
  fetchThresholdsThunk,
  upsertThresholdThunk,
  fetchAlertsThunk,
  runAlertsCheckThunk,
  acknowledgeAlertThunk,
  fetchInventorySettingsThunk,
  updateInventorySettingsThunk,
} from '@/store/thunks/inventoryThunks';
import { clearProductDetail } from '@/store/slices/inventorySlice';
import { formatDateTime } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import Tabs from '@/components/ui/Tabs';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';

export default function StockOverviewPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  const stockOverview = useSelector((state) => state.inventory.stockOverview);
  const byWarehouse = useSelector((state) => state.inventory.byWarehouse);
  const productDetail = useSelector((state) => state.inventory.productDetail);
  const thresholds = useSelector((state) => state.inventory.thresholds);
  const alerts = useSelector((state) => state.inventory.alerts);
  const verifyResult = useSelector((state) => state.inventory.verifyResult);
  const inventorySettings = useSelector((state) => state.inventory.inventorySettings);
  const roleCode = useSelector((state) => state.auth.currentUser?.roleCode);
  const loading = useSelector((state) => state.inventory.loading);
  const saving = useSelector((state) => state.inventory.saving);

  const categoryItems = useSelector((state) => state.masters.categoryItems || []);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);

  const [tab, setTab] = useState('overview'); // 'overview' | 'byWarehouse' | 'alerts' | 'thresholds'
  const [thrModal, setThrModal] = useState(false);
  const [thrForm, setThrForm] = useState({ productId: '', warehouseId: '', minStockKg: '500', isActive: true });
  const [settingsModal, setSettingsModal] = useState(false);
  const [invDraft, setInvDraft] = useState({ enabled: true, allowNegativeStock: false });
  const [pkpDraft, setPkpDraft] = useState({ varianceFlagPercent: 2, varianceFlagKg: 100, weighbridgeToleranceKg: 25, overdueAfterDays: 2, enforceVehicleSingleActive: true });

  const { filters, setFilter, resetFilters } = useTableFilters({
    categoryId: 'ALL',
    warehouseId: 'ALL',
    lowOnly: 'ALL',
    pageSize: 12,
  });

  const loadAll = () => {
    const params = { pageSize: 100 };
    if (filters.categoryId !== 'ALL') params.categoryId = filters.categoryId;
    if (filters.warehouseId !== 'ALL') params.warehouseId = filters.warehouseId;
    if (filters.lowOnly === 'LOW') params.lowOnly = 'true';
    if (filters.q) params.q = filters.q;

    dispatch(fetchStockOverviewThunk(params));
    dispatch(fetchStockByWarehouseThunk(params));
    dispatch(fetchAlertsThunk({ pageSize: 100 }));
    dispatch(fetchThresholdsThunk({ pageSize: 100 }));
  };

  useEffect(() => {
    dispatch(fetchProductCategoriesThunk());
    dispatch(fetchWarehousesThunk());
    dispatch(fetchProductsThunk({ pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, filters.categoryId, filters.warehouseId, filters.lowOnly]);

  const totalKg = useMemo(
    () => stockOverview.reduce((s, r) => s + Number(r.totalKg || 0), 0),
    [stockOverview]
  );
  const openAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'OPEN' || a.status === 'ACKNOWLEDGED'),
    [alerts]
  );
  const lowVarietyCount = useMemo(
    () => stockOverview.filter((r) => r.isLowStock).length,
    [stockOverview]
  );

  const filteredOverview = useMemo(() => {
    const q = (filters.q || '').toLowerCase();
    return stockOverview.filter((r) => {
      if (q && !(r.productName || '').toLowerCase().includes(q) && !(r.productCode || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [stockOverview, filters.q]);

  const overviewColumns = [
    alignCol({ key: 'productCode', label: 'Code', cellClassName: 'tabular-nums-slashed font-medium' }),
    alignCol({ key: 'productName', label: 'Product Variety', render: (r) => <span className="font-bold">{renderTruncated(r.productName, 'max-w-[140px] xl:max-w-[220px]')}</span> }),
    alignCol({ key: 'category', label: 'Category', render: (r) => r.category?.name || '—' }),
    alignCol({ key: 'totalKg', label: 'Total (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => `${r.totalKg} KG` }),
    alignCol({ key: 'quintals', label: 'Quintals', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.quintals} Qtl` }),
    alignCol({ key: 'bags', label: 'Bags', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => r.bags }),
    alignCol({ key: 'minStockKg', label: 'Min Level', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.minStockKg} KG` }),
    alignCol({
      key: 'isLowStock',
      label: 'Health',
      render: (r) => (
        <Badge status={r.isLowStock ? 'Low Stock' : 'Active'} className={COMPACT_BADGE}>
          {r.isLowStock ? 'Low Stock' : 'Healthy'}
        </Badge>
      ),
    }),
  ];

  const warehouseColumns = [
    alignCol({ key: 'warehouse', label: 'Godown', render: (r) => <span className="font-bold">{r.warehouse?.name}</span> }),
    alignCol({ key: 'product', label: 'Product Variety', render: (r) => r.product?.name }),
    alignCol({ key: 'category', label: 'Category', render: (r) => r.product?.category?.name || '—' }),
    alignCol({ key: 'quantityKg', label: 'Balance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => `${r.quantityKg} KG` }),
    alignCol({ key: 'quintals', label: 'Quintals', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.quintals} Qtl` }),
    alignCol({ key: 'minStockKg', label: 'Threshold', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.minStockKg} KG` }),
    alignCol({
      key: 'isLowStock',
      label: 'Status',
      render: (r) => <Badge status={r.isLowStock ? 'Low Stock' : 'Active'} className={COMPACT_BADGE}>{r.isLowStock ? 'Low' : 'OK'}</Badge>,
    }),
  ];

  const handleSaveThreshold = async (e) => {
    e.preventDefault();
    if (!thrForm.productId) return;
    try {
      await dispatch(
        upsertThresholdThunk({
          productId: thrForm.productId,
          warehouseId: thrForm.warehouseId || null,
          minStockKg: thrForm.minStockKg,
          isActive: Boolean(thrForm.isActive),
        })
      ).unwrap();
      setThrModal(false);
      loadAll();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save threshold.' }));
    }
  };

  return (
    <div>
      <PageHeader
        title="Inventory & Stock Overview"
        subtitle="Authoritative stock balances computed from the append-only KG ledger across godowns"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadAll}>
              Refresh
            </Button>
            {canAny(['inventory.ledger.view', 'inventory.view']) && (
              <Button size="sm" variant="outline" icon={LuShieldCheck} loading={saving} onClick={() => dispatch(verifyStockBalancesThunk())}>
                Verify Ledger
              </Button>
            )}
            {can('inventory.settings.manage') && (
              <Button
                size="sm"
                variant="outline"
                icon={LuSlidersHorizontal}
                onClick={async () => {
                  const res = await dispatch(fetchInventorySettingsThunk()).unwrap();
                  setInvDraft(res.inventory || { enabled: true, allowNegativeStock: false });
                  setPkpDraft(res.pickups || { varianceFlagPercent: 2, varianceFlagKg: 100, weighbridgeToleranceKg: 25, overdueAfterDays: 2, enforceVehicleSingleActive: true });
                  setSettingsModal(true);
                }}
              >
                Rules
              </Button>
            )}
            {canAny(['inventory.edit', 'inventory.transfer', 'inventory.adjustment.create']) && (
              <Button variant="outline" size="sm" icon={LuArrowRightLeft} onClick={() => navigate('/inventory/transfers')}>
                Transfers &amp; Adjustments
              </Button>
            )}
            {canAny(['inventory.edit', 'inventory.ledger.view', 'inventory.dispatch']) && (
              <Button size="sm" onClick={() => navigate('/inventory/movements')}>
                Ledger &amp; Dispatches
              </Button>
            )}
          </div>
        }
      />

      {verifyResult && (
        <div className={`mb-4 rounded-lg border px-3 py-2 text-xs flex items-center justify-between ${verifyResult.matched ? 'border-success/40 bg-success-soft/20 text-success' : 'border-danger/40 bg-danger-soft/20 text-danger'}`}>
          <span>
            Ledger Verification ({formatDateTime(verifyResult.verifiedAt)}): {verifyResult.matched ? `Verified — ${verifyResult.checkedPairs} pairs match SUM(stock_movements).` : `${verifyResult.mismatchCount} mismatch(es) found!`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <StatCard label="Total Available Stock" value={`${(totalKg / 100).toFixed(2)} Qtl`} subtext={`${totalKg.toFixed(3)} KG across ${warehouses.length} godowns`} icon={LuPackage} />
        <StatCard label="Low-Stock Varieties" value={`${lowVarietyCount} Varieties`} subtext="At or below minimum KG threshold" tone={lowVarietyCount > 0 ? 'warning' : 'success'} icon={LuTriangleAlert} />
        <StatCard label="Active Low-Stock Alerts" value={`${openAlerts.length} Alerts`} subtext="OPEN or ACKNOWLEDGED notifications" tone={openAlerts.length > 0 ? 'danger' : 'success'} icon={LuTriangleAlert} />
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { key: 'overview', label: 'By Product', count: filteredOverview.length },
          { key: 'byWarehouse', label: 'By Warehouse', count: byWarehouse.length },
          { key: 'alerts', label: 'Low-Stock Alerts', count: openAlerts.length },
          { key: 'thresholds', label: 'Minimum Thresholds', count: thresholds.length },
        ]}
      />

      {(tab === 'overview' || tab === 'byWarehouse') && (
        <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search variety or code..." onReset={resetFilters}>
          <Select
            value={filters.categoryId}
            onChange={(e) => setFilter('categoryId', e.target.value)}
            options={[{ value: 'ALL', label: 'All Categories' }, ...categoryItems.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Select
            value={filters.warehouseId}
            onChange={(e) => setFilter('warehouseId', e.target.value)}
            options={[{ value: 'ALL', label: 'All Godowns' }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]}
          />
          <Select
            value={filters.lowOnly}
            onChange={(e) => setFilter('lowOnly', e.target.value)}
            options={[{ value: 'ALL', label: 'All Stock Health' }, { value: 'LOW', label: 'Low Stock Only' }]}
          />
        </FilterBar>
      )}

      {tab === 'overview' && (
        <DataTable
          columns={overviewColumns}
          data={filteredOverview}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          pageSizeOptions={[12, 25, 50]}
          alwaysShowPagination
          itemLabel="varieties"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => dispatch(fetchProductStockDetailThunk(r.productId))}
          exportFileName="mill-erp-stock-overview"
        />
      )}

      {tab === 'byWarehouse' && (
        <DataTable
          columns={warehouseColumns}
          data={byWarehouse}
          page={filters.page}
          pageSize={filters.pageSize}
          onPageChange={(p) => setFilter('page', p)}
          onPageSizeChange={(size) => setFilter('pageSize', size)}
          alwaysShowPagination
          itemLabel="balances"
          scrollClassName="overflow-x-auto"
          exportFileName="mill-erp-stock-by-warehouse"
        />
      )}

      {tab === 'alerts' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              loading={saving}
              onClick={async () => {
                await dispatch(runAlertsCheckThunk()).unwrap();
                loadAll();
              }}
            >
              Run Low-Stock Check Now
            </Button>
          </div>
          <DataTable
            data={alerts}
            alwaysShowPagination
            itemLabel="alerts"
            scrollClassName="overflow-x-auto"
            columns={[
              alignCol({ key: 'product', label: 'Variety', render: (r) => <span className="font-bold">{r.product?.name}</span> }),
              alignCol({ key: 'warehouse', label: 'Scope / Godown', render: (r) => r.warehouse?.name || 'All Warehouses (Global)' }),
              alignCol({ key: 'currentKg', label: 'Current (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-bold text-danger' }),
              alignCol({ key: 'thresholdKg', label: 'Threshold (KG)', align: 'right', cellClassName: 'tabular-nums-slashed' }),
              alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
              alignCol({ key: 'firstTriggeredAt', label: 'Triggered', render: (r) => formatDateTime(r.firstTriggeredAt) }),
              alignCol({
                key: 'actions',
                label: 'Action',
                align: 'right',
                render: (r) =>
                  r.status === 'OPEN' && canAny(['inventory.thresholds.manage', 'inventory.edit']) ? (
                    <Button
                      size="xs"
                      variant="outline"
                      icon={LuCheck}
                      onClick={async () => {
                        await dispatch(acknowledgeAlertThunk(r.id)).unwrap();
                        loadAll();
                      }}
                    >
                      Acknowledge
                    </Button>
                  ) : (
                    <span className="text-xs text-muted">{r.acknowledgedBy?.name || '—'}</span>
                  ),
              }),
            ]}
          />
        </div>
      )}

      {tab === 'thresholds' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            {can('inventory.thresholds.manage') && (
              <Button
                size="sm"
                icon={LuSlidersHorizontal}
                onClick={() => {
                  setThrForm({
                    productId: products[0]?.id || '',
                    warehouseId: '',
                    minStockKg: '500',
                    isActive: true,
                  });
                  setThrModal(true);
                }}
              >
                Set Minimum Threshold
              </Button>
            )}
          </div>
          <DataTable
            data={thresholds}
            alwaysShowPagination
            itemLabel="thresholds"
            scrollClassName="overflow-x-auto"
            columns={[
              alignCol({ key: 'product', label: 'Variety', render: (r) => <span className="font-bold">{r.product?.name}</span> }),
              alignCol({ key: 'warehouse', label: 'Godown Scope', render: (r) => r.warehouse?.name || 'Global (All Godowns)' }),
              alignCol({ key: 'minStockKg', label: 'Minimum (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold' }),
              alignCol({ key: 'isActive', label: 'Status', render: (r) => <Badge status={r.isActive ? 'Active' : 'Inactive'} className={COMPACT_BADGE} /> }),
              alignCol({ key: 'updatedAt', label: 'Updated', render: (r) => formatDateTime(r.updatedAt) }),
            ]}
          />
        </div>
      )}

      <Modal open={Boolean(productDetail)} onClose={() => dispatch(clearProductDetail())} title={productDetail?.product?.name || 'Product Stock Detail'} size="lg">
        {productDetail && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted">Code: <strong>{productDetail.product.code}</strong> • Global Min: <strong>{productDetail.globalThresholdKg} KG</strong></span>
              <span className="text-sm font-bold text-accent">{productDetail.totalKg} KG ({productDetail.quintals} Qtl)</span>
            </div>
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Godown</th>
                    <th className="p-2 text-right">Balance (KG)</th>
                    <th className="p-2 text-right">Min (KG)</th>
                    <th className="p-2 text-center">Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {productDetail.byWarehouse.map((w) => (
                    <tr key={w.warehouseId}>
                      <td className="p-2 font-medium">{w.warehouseName} ({w.warehouseCode})</td>
                      <td className="p-2 text-right tabular-nums-slashed font-semibold">{w.quantityKg}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{w.minStockKg}</td>
                      <td className="p-2 text-center"><Badge status={w.isLowStock ? 'Low Stock' : 'Active'} className={COMPACT_BADGE} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {productDetail.recentMovements?.length > 0 && (
              <div>
                <p className="font-semibold mb-1.5">Recent Ledger Movements</p>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {productDetail.recentMovements.map((m) => (
                    <div key={m.id} className="flex justify-between rounded border border-border px-2.5 py-1.5">
                      <span>{m.movementDate} • {m.movementType} ({m.sourceNumber || '—'}) • {m.warehouse?.code}</span>
                      <span className={`font-bold tabular-nums-slashed ${Number(m.quantityKg) >= 0 ? 'text-success' : 'text-danger'}`}>
                        {Number(m.quantityKg) >= 0 ? `+${m.quantityKg}` : m.quantityKg} KG
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={thrModal} onClose={() => setThrModal(false)} title="Configure Minimum Stock Threshold" size="sm">
        <form onSubmit={handleSaveThreshold} className="space-y-3">
          <Select
            label="Product Variety"
            required
            value={thrForm.productId}
            onChange={(e) => setThrForm({ ...thrForm, productId: e.target.value })}
            options={products.map((p) => ({ value: p.id, label: p.name }))}
          />
          <Select
            label="Warehouse Scope"
            value={thrForm.warehouseId}
            onChange={(e) => setThrForm({ ...thrForm, warehouseId: e.target.value })}
            options={[{ value: '', label: 'Global (Sum of All Godowns)' }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]}
          />
          <Input
            label="Minimum Threshold (KG)"
            type="number"
            step="0.001"
            min="0"
            required
            value={thrForm.minStockKg}
            onChange={(e) => setThrForm({ ...thrForm, minStockKg: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setThrModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Threshold</Button>
          </div>
        </form>
      </Modal>

      <Modal open={settingsModal} onClose={() => setSettingsModal(false)} title="Inventory & Pickup Rules" size="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const nextInv = roleCode === 'OW'
                ? invDraft
                : { enabled: invDraft.enabled };
              await dispatch(
                updateInventorySettingsThunk({
                  inventory: nextInv,
                  pickups: pkpDraft,
                  versions: inventorySettings?.versions,
                })
              ).unwrap();
              setSettingsModal(false);
            } catch (err) {
              dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update rules.' }));
            }
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <Input label="Variance Flag (%)" type="number" step="0.1" value={pkpDraft.varianceFlagPercent ?? 2} onChange={(e) => setPkpDraft({ ...pkpDraft, varianceFlagPercent: Number(e.target.value) || 0 })} />
            <Input label="Variance Flag (KG)" type="number" value={pkpDraft.varianceFlagKg ?? 100} onChange={(e) => setPkpDraft({ ...pkpDraft, varianceFlagKg: Number(e.target.value) || 0 })} />
            <Input label="Weighbridge Tolerance (KG)" type="number" value={pkpDraft.weighbridgeToleranceKg ?? 25} onChange={(e) => setPkpDraft({ ...pkpDraft, weighbridgeToleranceKg: Number(e.target.value) || 0 })} />
            <Input label="Overdue After (Days)" type="number" value={pkpDraft.overdueAfterDays ?? 2} onChange={(e) => setPkpDraft({ ...pkpDraft, overdueAfterDays: Number(e.target.value) || 0 })} />
          </div>
          <label className="flex items-center justify-between rounded border border-border p-2.5 cursor-pointer">
            <span>Enforce single active pickup per vehicle</span>
            <input type="checkbox" checked={pkpDraft.enforceVehicleSingleActive !== false} onChange={(e) => setPkpDraft({ ...pkpDraft, enforceVehicleSingleActive: e.target.checked })} />
          </label>
          <label className="flex items-center justify-between rounded border border-border p-2.5 cursor-pointer">
            <span>Enable inventory tracking</span>
            <input type="checkbox" checked={invDraft.enabled !== false} onChange={(e) => setInvDraft({ ...invDraft, enabled: e.target.checked })} />
          </label>
          {roleCode === 'OW' && (
            <label className="flex items-center justify-between rounded border border-border p-2.5 cursor-pointer">
              <span>Allow negative stock (Owner only)</span>
              <input type="checkbox" checked={Boolean(invDraft.allowNegativeStock)} onChange={(e) => setInvDraft({ ...invDraft, allowNegativeStock: e.target.checked })} />
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setSettingsModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Rules</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
