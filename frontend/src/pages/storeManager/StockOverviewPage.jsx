import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useLocation } from 'react-router';
import {
  LuPackage,
  LuTriangleAlert,
  LuArrowRightLeft,
  LuShieldCheck,
  LuRefreshCw,
  LuSlidersHorizontal,
  LuCheck,
  LuX,
  LuIndianRupee,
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
import { formatDateTime, formatINR, formatCompactINR, toPaise } from '@/utils/formatters';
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

const fmt2 = (val) => Number(val || 0).toFixed(2);

export default function StockOverviewPage() {
  const navigate = useNavigate();
  const location = useLocation();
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

  const getInitialTab = () => {
    const params = new URLSearchParams(location.search);
    const tabParam = params.get('tab');
    if (tabParam && ['overview', 'byWarehouse', 'alerts', 'thresholds'].includes(tabParam)) {
      return tabParam;
    }
    if (params.get('lowOnly') === 'LOW') {
      return 'alerts';
    }
    return 'overview';
  };
  const [tab, setTab] = useState(getInitialTab); // 'overview' | 'byWarehouse' | 'alerts' | 'thresholds'
  const [selectedWarehouse, setSelectedWarehouse] = useState(null);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [thrModal, setThrModal] = useState(false);
  const [thrForm, setThrForm] = useState({ productId: '', warehouseId: '', minStockKg: '500', isActive: true });
  const [settingsModal, setSettingsModal] = useState(false);
  const [loadingRules, setLoadingRules] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [invDraft, setInvDraft] = useState({ enabled: true, allowNegativeStock: false });
  const [pkpDraft, setPkpDraft] = useState({ varianceFlagPercent: 2, varianceFlagKg: 100, weighbridgeToleranceKg: 25, overdueAfterDays: 2, enforceVehicleSingleActive: true });

  const { filters, setFilter, resetFilters } = useTableFilters({
    categoryId: 'ALL',
    warehouseId: 'ALL',
    lowOnly: 'ALL',
    pageSize: 8,
  });

  const loadAll = (activeTab = tab) => {
    const params = { pageSize: 100 };
    if (filters.categoryId !== 'ALL') params.categoryId = filters.categoryId;
    if (filters.warehouseId !== 'ALL') params.warehouseId = filters.warehouseId;
    if (filters.lowOnly === 'LOW') params.lowOnly = 'true';
    if (filters.q) params.q = filters.q;

    if (activeTab === 'overview') {
      dispatch(fetchStockOverviewThunk(params));
    } else if (activeTab === 'byWarehouse') {
      dispatch(fetchStockByWarehouseThunk(params));
    } else if (activeTab === 'alerts') {
      dispatch(fetchAlertsThunk({ pageSize: 100 }));
    } else if (activeTab === 'thresholds') {
      dispatch(fetchThresholdsThunk({ pageSize: 100 }));
    }
  };

  useEffect(() => {
    dispatch(fetchProductCategoriesThunk());
    dispatch(fetchWarehousesThunk());
    dispatch(fetchProductsThunk({ pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    loadAll(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, tab, filters.categoryId, filters.warehouseId, filters.lowOnly]);

  const totalKg = useMemo(
    () => stockOverview.reduce((s, r) => s + Number(r.totalKg || 0), 0),
    [stockOverview]
  );
  const totalValuePaise = useMemo(
    () => stockOverview.reduce((s, r) => s + toPaise(r.stockValue || 0), 0),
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
      if (filters.lowOnly === 'LOW' && !r.isLowStock) {
        const minKg = Number(r.minStockKg || 0);
        const curKg = Number(r.totalKg || 0);
        if (!(minKg > 0 && curKg < minKg)) return false;
      }
      if (q && !(r.productName || '').toLowerCase().includes(q) && !(r.productCode || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [stockOverview, filters.q, filters.lowOnly]);

  const overviewColumns = [
    alignCol({ key: 'productCode', label: 'Code', cellClassName: 'tabular-nums-slashed font-medium' }),
    alignCol({ key: 'productName', label: 'Product Variety', render: (r) => <span className="font-bold">{renderTruncated(r.productName, 'max-w-[140px] xl:max-w-[220px]')}</span> }),
    alignCol({ key: 'category', label: 'Category', render: (r) => r.category?.name || '—' }),
    alignCol({ key: 'totalKg', label: 'Total (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => `${fmt2(r.totalKg)} KG` }),
    alignCol({ key: 'quintals', label: 'Quintals', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${fmt2(r.quintals)} Qtl` }),
    alignCol({ key: 'bags', label: 'Bags', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => fmt2(r.bags) }),
    alignCol({
      key: 'avgRatePerQtl',
      label: 'Rate / Qtl',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-muted',
      render: (r) => (Number(r.avgRatePerQtl || 0) > 0 ? formatINR(toPaise(r.avgRatePerQtl)) : '—'),
    }),
    alignCol({
      key: 'stockValue',
      label: 'Stock Value',
      align: 'right',
      cellClassName: 'tabular-nums-slashed font-bold text-accent',
      render: (r) => (Number(r.stockValue || 0) > 0 ? formatINR(toPaise(r.stockValue)) : '—'),
      footer: (list) => formatINR(list.reduce((s, r) => s + toPaise(r.stockValue || 0), 0)),
    }),
    alignCol({ key: 'minStockKg', label: 'Min Level', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${fmt2(r.minStockKg)} KG` }),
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
    alignCol({ key: 'code', label: 'Code', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => r.warehouse?.code || '—' }),
    alignCol({ key: 'warehouse', label: 'Godown', render: (r) => <span className="font-bold">{r.warehouse?.name}</span> }),
    alignCol({ key: 'product', label: 'Product Variety', render: (r) => r.product?.name }),
    alignCol({ key: 'category', label: 'Category', render: (r) => r.product?.category?.name || '—' }),
    alignCol({ key: 'quantityKg', label: 'Balance (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => `${fmt2(r.quantityKg)} KG` }),
    alignCol({ key: 'quintals', label: 'Quintals', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${fmt2(r.quintals)} Qtl` }),
    alignCol({
      key: 'avgRatePerQtl',
      label: 'Rate / Qtl',
      align: 'right',
      cellClassName: 'tabular-nums-slashed text-muted',
      render: (r) => (Number(r.avgRatePerQtl || 0) > 0 ? formatINR(toPaise(r.avgRatePerQtl)) : '—'),
    }),
    alignCol({
      key: 'stockValue',
      label: 'Stock Value',
      align: 'right',
      cellClassName: 'tabular-nums-slashed font-bold text-accent',
      render: (r) => (Number(r.stockValue || 0) > 0 ? formatINR(toPaise(r.stockValue)) : '—'),
      footer: (list) => formatINR(list.reduce((s, r) => s + toPaise(r.stockValue || 0), 0)),
    }),
    alignCol({ key: 'minStockKg', label: 'Threshold', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${fmt2(r.minStockKg)} KG` }),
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
        subtitle="Live godown-wise stock balances from the KG ledger"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={() => loadAll(tab)}>
              Refresh
            </Button>
            {canAny(['inventory.ledger.view', 'inventory.view']) && (
              <Button
                size="sm"
                variant="outline"
                icon={LuShieldCheck}
                loading={verifying}
                onClick={() => {
                  setVerifyBannerDismissed(false);
                  setVerifyModalOpen(true);
                  setVerifying(true);
                  dispatch(verifyStockBalancesThunk()).finally(() => setVerifying(false));
                  if (!byWarehouse.length) dispatch(fetchStockByWarehouseThunk({ pageSize: 100 }));
                }}
              >
                Verify Ledger
              </Button>
            )}
            {can('inventory.settings.manage') && (
              <Button
                size="sm"
                variant="outline"
                icon={LuSlidersHorizontal}
                loading={loadingRules}
                onClick={async () => {
                  setLoadingRules(true);
                  try {
                    const res = await dispatch(fetchInventorySettingsThunk()).unwrap();
                    setInvDraft(res.inventory || { enabled: true, allowNegativeStock: false });
                    setPkpDraft(res.pickups || { varianceFlagPercent: 2, varianceFlagKg: 100, weighbridgeToleranceKg: 25, overdueAfterDays: 2, enforceVehicleSingleActive: true });
                    setSettingsModal(true);
                  } finally {
                    setLoadingRules(false);
                  }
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

      {verifyResult && !verifyBannerDismissed && (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            verifyResult.matched
              ? 'border-success/50 bg-success-soft/50 text-success'
              : 'border-danger/50 bg-danger-soft/50 text-danger'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <LuShieldCheck className="w-4 h-4 shrink-0" />
            <div>
              <span className="font-bold block">
                {verifyResult.matched
                  ? `Ledger Verified — ${verifyResult.checkedPairs} pair(s) match SUM(stock_movements)`
                  : `Ledger Mismatch — ${verifyResult.mismatchCount} mismatch(es) found!`}
              </span>
              <span className="text-[11px] opacity-85">
                Checked at {formatDateTime(verifyResult.verifiedAt)} • All godown & variety balances match the stock movements ledger.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => setVerifyModalOpen(true)}>
              View Details
            </Button>
            <button
              type="button"
              onClick={() => setVerifyBannerDismissed(true)}
              className="p-1 rounded-md hover:bg-black/10 transition-colors"
              title="Dismiss"
              aria-label="Dismiss verification banner"
            >
              <LuX className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <StatCard label="Total Available Stock" value={`${fmt2(totalKg / 100)} Qtl`} subtext={`${fmt2(totalKg)} KG across ${warehouses.length} godowns`} icon={LuPackage} />
        <StatCard label="Total Stock Value" value={formatCompactINR(totalValuePaise)} subtext={`${formatINR(totalValuePaise)} (weighted avg)`} tone="info" icon={LuIndianRupee} />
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
          pageSizeOptions={[8, 12, 25, 50]}
          alwaysShowPagination
          showTotals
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
          pageSizeOptions={[8, 12, 25, 50]}
          alwaysShowPagination
          showTotals
          itemLabel="balances"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => {
            if (r.warehouse) {
              setSelectedWarehouse(r.warehouse);
            }
          }}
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
            page={filters.page}
            pageSize={filters.pageSize}
            onPageChange={(p) => setFilter('page', p)}
            onPageSizeChange={(size) => setFilter('pageSize', size)}
            pageSizeOptions={[8, 12, 25, 50]}
            alwaysShowPagination
            itemLabel="alerts"
            scrollClassName="overflow-x-auto"
            columns={[
              alignCol({ key: 'product', label: 'Variety', render: (r) => <span className="font-bold">{r.product?.name}</span> }),
              alignCol({ key: 'warehouse', label: 'Scope / Godown', render: (r) => r.warehouse?.name || 'All Warehouses (Global)' }),
              alignCol({ key: 'currentKg', label: 'Current (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-bold text-danger', render: (r) => fmt2(r.currentKg) }),
              alignCol({ key: 'thresholdKg', label: 'Threshold (KG)', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => fmt2(r.thresholdKg) }),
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
            page={filters.page}
            pageSize={filters.pageSize}
            onPageChange={(p) => setFilter('page', p)}
            onPageSizeChange={(size) => setFilter('pageSize', size)}
            pageSizeOptions={[8, 12, 25, 50]}
            alwaysShowPagination
            itemLabel="thresholds"
            scrollClassName="overflow-x-auto"
            columns={[
              alignCol({ key: 'product', label: 'Variety', render: (r) => <span className="font-bold">{r.product?.name}</span> }),
              alignCol({ key: 'warehouse', label: 'Godown Scope', render: (r) => r.warehouse?.name || 'Global (All Godowns)' }),
              alignCol({ key: 'minStockKg', label: 'Minimum (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => fmt2(r.minStockKg) }),
              alignCol({ key: 'isActive', label: 'Status', render: (r) => <Badge status={r.isActive ? 'Active' : 'Inactive'} className={COMPACT_BADGE} /> }),
              alignCol({ key: 'updatedAt', label: 'Updated', render: (r) => formatDateTime(r.updatedAt) }),
            ]}
          />
        </div>
      )}

      <Modal
        open={Boolean(selectedWarehouse)}
        onClose={() => setSelectedWarehouse(null)}
        title={selectedWarehouse ? `${selectedWarehouse.name} (${selectedWarehouse.code})` : 'Warehouse Stock'}
        size="lg"
      >
        {selectedWarehouse && (() => {
          const whItems = byWarehouse.filter((r) => r.warehouseId === selectedWarehouse.id);
          const whTotalKg = whItems.reduce((sum, r) => sum + Number(r.quantityKg || 0), 0);
          return (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted">
                  Godown Code: <strong>{selectedWarehouse.code}</strong> • Products: <strong>{whItems.length}</strong>
                </span>
                <span className="text-sm font-bold text-accent tabular-nums-slashed">
                  {whTotalKg.toFixed(3)} KG ({(whTotalKg / 100).toFixed(3)} Qtl)
                </span>
              </div>
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-alt border-b border-border">
                    <tr>
                      <th className="p-2 text-left">Code</th>
                      <th className="p-2 text-left">Product Variety</th>
                      <th className="p-2 text-left">Category</th>
                      <th className="p-2 text-right">Balance (KG)</th>
                      <th className="p-2 text-right">Quintals</th>
                      <th className="p-2 text-right">Min (KG)</th>
                      <th className="p-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {whItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-muted">No stock recorded in this godown.</td>
                      </tr>
                    ) : whItems.map((item) => (
                      <tr key={item.productId} className="hover:bg-surface-alt/50">
                        <td className="p-2 tabular-nums-slashed font-medium">{item.product?.code || '—'}</td>
                        <td className="p-2 font-semibold">{item.product?.name || '—'}</td>
                        <td className="p-2 text-muted">{item.product?.category?.name || '—'}</td>
                        <td className="p-2 text-right tabular-nums-slashed font-semibold">{fmt2(item.quantityKg)} KG</td>
                        <td className="p-2 text-right tabular-nums-slashed">{fmt2(item.quintals)} Qtl</td>
                        <td className="p-2 text-right tabular-nums-slashed">{fmt2(item.minStockKg)} KG</td>
                        <td className="p-2 text-center">
                          <Badge status={item.isLowStock ? 'Low Stock' : 'Active'} className={COMPACT_BADGE}>
                            {item.isLowStock ? 'Low' : 'OK'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {whItems.length > 0 && (
                    <tfoot className="bg-surface-alt border-t border-border font-bold">
                      <tr>
                        <td colSpan={3} className="p-2 text-left">Total Stock in Godown</td>
                        <td className="p-2 text-right tabular-nums-slashed">{fmt2(whTotalKg)} KG</td>
                        <td className="p-2 text-right tabular-nums-slashed">{fmt2(whTotalKg / 100)} Qtl</td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              <div className="flex justify-end">
                <Button size="sm" variant="outline" onClick={() => setSelectedWarehouse(null)}>Close</Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={Boolean(productDetail)} onClose={() => dispatch(clearProductDetail())} title={productDetail?.product?.name || 'Product Stock Detail'} size="lg">
        {productDetail && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted">Code: <strong>{productDetail.product.code}</strong> • Global Min: <strong>{fmt2(productDetail.globalThresholdKg)} KG</strong></span>
              <span className="text-sm font-bold text-accent">{fmt2(productDetail.totalKg)} KG ({fmt2(productDetail.quintals)} Qtl)</span>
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
                      <td className="p-2 text-right tabular-nums-slashed font-semibold">{fmt2(w.quantityKg)}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{fmt2(w.minStockKg)}</td>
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
                        {Number(m.quantityKg) >= 0 ? `+${fmt2(m.quantityKg)}` : fmt2(m.quantityKg)} KG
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
              setSavingRules(true);
              try {
                await dispatch(
                  updateInventorySettingsThunk({
                    inventory: nextInv,
                    pickups: pkpDraft,
                    versions: inventorySettings?.versions,
                  })
                ).unwrap();
              } finally {
                setSavingRules(false);
              }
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
            <Button type="submit" loading={savingRules}>Save Rules</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={verifyModalOpen}
        onClose={() => setVerifyModalOpen(false)}
        title="Ledger Verification (Audit Check)"
        size="xl"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-lg border border-accent/30 bg-accent-soft/20 p-3 leading-relaxed">
            <p className="font-semibold text-accent mb-1">What does this audit check?</p>
            <p className="font-medium text-ink/90">
              Reconciles each <span className="font-semibold text-accent">(Godown, Product Variety)</span> stock balance
              against the cumulative sum of its immutable <code className="font-mono text-[11px] font-semibold text-accent">stock_movements</code> ledger
              (Opening, Inward, Dispatch, Transfer, and Adjustment entries) to ensure zero inventory discrepancy.
            </p>
          </div>

          {verifying ? (
            <div className="flex items-center justify-center gap-2 py-8 text-muted">
              <LuRefreshCw className="w-4 h-4 animate-spin text-accent" />
              <span>Verifying ledger balances across godowns...</span>
            </div>
          ) : verifyResult ? (
            <div className="space-y-3">
              <div
                className={`rounded-lg border p-3 flex items-start gap-2.5 ${
                  verifyResult.matched
                    ? 'border-success/40 bg-success-soft/20 text-success'
                    : 'border-danger/40 bg-danger-soft/20 text-danger'
                }`}
              >
                <LuShieldCheck className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">
                    {verifyResult.matched
                      ? `Verified — ${verifyResult.checkedPairs} pair(s) match SUM(stock_movements)`
                      : `${verifyResult.mismatchCount} mismatch(es) found!`}
                  </p>
                  <p className="text-[11px] opacity-85 mt-0.5">
                    Verified at: {formatDateTime(verifyResult.verifiedAt)}
                  </p>
                </div>
              </div>

              {byWarehouse.length > 0 && (
                <div>
                  <p className="font-semibold text-ink mb-2">Verified Godowns & Varieties ({byWarehouse.length})</p>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-alt border-b border-border text-muted">
                        <tr>
                          <th className="p-2 text-left">Code</th>
                          <th className="p-2 text-left">Godown</th>
                          <th className="p-2 text-left">Variety</th>
                          <th className="p-2 text-right">Balance (KG)</th>
                          <th className="p-2 text-center">Audit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {byWarehouse.map((r, i) => (
                          <tr key={i} className="border-b border-border/60 last:border-0">
                            <td className="p-2 tabular-nums-slashed font-semibold text-xs">{r.warehouse?.code || '—'}</td>
                            <td className="p-2 font-medium">{r.warehouse?.name || '—'}</td>
                            <td className="p-2">{r.product?.name || '—'}</td>
                            <td className="p-2 text-right tabular-nums-slashed font-semibold">{fmt2(r.quantityKg)} KG</td>
                            <td className="p-2 text-center">
                              <Badge status={verifyResult.matched ? 'Active' : 'Low Stock'} className={COMPACT_BADGE}>
                                {verifyResult.matched ? 'Matched' : 'Check'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              loading={verifying}
              onClick={() => {
                setVerifying(true);
                dispatch(verifyStockBalancesThunk()).finally(() => setVerifying(false));
              }}
            >
              Run Again
            </Button>
            <Button size="sm" onClick={() => setVerifyModalOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
