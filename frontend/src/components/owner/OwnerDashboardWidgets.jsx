import { useState, useEffect, useRef, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { Link } from 'react-router';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  Cell,
} from 'recharts';
import {
  LuShoppingCart,
  LuFileText,
  LuUsers,
  LuWallet,
  LuCircleCheck,
  LuPackage,
  LuTriangleAlert,
  LuActivity,
  LuArrowRight,
  LuShieldCheck,
} from 'react-icons/lu';
import { selectTheme } from '@/store/slices/authSlice';
import { fetchActivityLogsThunk } from '@/store/slices/adminSlice';
import { warehousesSelectors, fetchWarehousesThunk } from '@/store/slices/mastersSlice';
import { fetchStockOverviewThunk, fetchStockByWarehouseThunk } from '@/store/thunks/inventoryThunks';
import { formatCompactINR, formatINR, formatDateTime } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

const CHART_ANIM = {
  barDuration: 950,
  lineDuration: 1150,
  easing: 'ease-out',
};

const CATEGORY_PALETTE = [
  '#2C3B4D', // Slate Blue
  '#A35139', // Truffle
  '#D97736', // Warm Flame
  '#3A6B5C', // Deep Sage
  '#5D737E', // Steel Teal
  '#B5833B', // Ochre
  '#6E546B', // Muted Plum
];

const CATEGORY_PALETTE_DARK = [
  '#EEE9DF', // Palladian
  '#FFB162', // Flame
  '#D07A5E', // Light Truffle
  '#7CB7A3', // Sage
  '#94B4C1', // Sky Slate
  '#E0B86A', // Sand Gold
  '#BFA2BC', // Soft Plum
];

const LOW_STOCK_LIMIT = 5;

function formatActionLabel(action = '') {
  if (!action) return 'Activity';
  return String(action)
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatEntityLabel(entityType = '') {
  if (!entityType) return '';
  return String(entityType)
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getActionDotClass(action = '') {
  const upper = String(action).toUpperCase();
  if (/APPROVE|CREATE|POST|COMPLETE|UPLOAD|IMPORT/.test(upper)) return 'bg-success';
  if (/REJECT|DELETE|CANCEL|REVERSE|FAIL/.test(upper)) return 'bg-danger';
  if (/UPDATE|EDIT|SUBMIT|OVERRIDE|TOGGLE/.test(upper)) return 'bg-warning';
  return 'bg-info';
}

/** Reveals and mounts a chart when its section scrolls into view so animations are always visible. */
function AnimatedChartBox({ heightClass, children }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      className={`relative ${heightClass} w-full transition-all duration-500 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      }`}
    >
      <div className="absolute inset-0">{visible ? children : null}</div>
    </div>
  );
}

function CurrencyTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-border bg-surface/95 backdrop-blur-xs px-3 py-2 shadow-lg text-xs">
      <p className="font-bold text-main mb-1">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="font-semibold text-main tabular-nums-slashed">
              ₹{Number(entry.value || 0).toLocaleString('en-IN')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StockCategoryTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-xl border border-border bg-surface/95 backdrop-blur-xs px-3 py-2.5 shadow-lg text-xs min-w-[175px]">
      <div className="flex items-center gap-2 mb-1.5">
        <span
          className="h-2.5 w-2.5 rounded-sm shrink-0"
          style={{ backgroundColor: payload[0]?.color }}
        />
        <p className="font-bold text-main">{item.category}</p>
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex justify-between gap-4">
          <span className="text-muted">Quantity</span>
          <span className="font-semibold text-main tabular-nums-slashed">
            {item.qtyQuintals.toFixed(2)} Qtl
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted">Weight (KG)</span>
          <span className="font-medium text-main tabular-nums-slashed">
            {item.qtyKg.toLocaleString('en-IN', { maximumFractionDigits: 1 })} KG
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted">Share</span>
          <span className="font-semibold text-main tabular-nums-slashed">
            {item.sharePercent.toFixed(1)}%
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-muted">Varieties</span>
          <span className="font-medium text-main tabular-nums-slashed">{item.varietyCount}</span>
        </div>
      </div>
    </div>
  );
}

export default function OwnerDashboardWidgets({ metrics, liveWidgets = [], liveAnalytics = null }) {
  const dispatch = useDispatch();
  const theme = useSelector(selectTheme);
  const stockOverview = useSelector((state) => state.inventory.stockOverview || []);
  const byWarehouse = useSelector((state) => state.inventory.byWarehouse || []);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const stockLoading = useSelector((state) => state.inventory.loading);
  const rawActivityLogs = useSelector((state) => state.admin.activityLogs || []);
  const activityLoading = useSelector((state) => state.admin.activityLoading);
  const isDark = theme === 'dark';

  const widgetMap = useMemo(
    () => Object.fromEntries((liveWidgets || []).map((w) => [w.key, w])),
    [liveWidgets]
  );

  const livePurchasesPaise = widgetMap.totalPurchases?.value !== undefined
    ? Math.round(Number(widgetMap.totalPurchases.value || 0) * 100)
    : metrics.totalPurchasesPaise;
  const liveSalesBilledPaise = widgetMap.totalSales?.value !== undefined
    ? Math.round(Number(widgetMap.totalSales.value || 0) * 100)
    : metrics.totalSalesPaise;
  const liveSalesReceivedPaise = widgetMap.totalSales?.receivedAmount !== undefined
    ? Math.round(Number(widgetMap.totalSales.receivedAmount || 0) * 100)
    : Math.max(0, liveSalesBilledPaise - (metrics.customerOutstandingPaise || 0));
  const liveUpcomingPaise = widgetMap.upcomingSalesAmount?.value !== undefined
    ? Math.round(Number(widgetMap.upcomingSalesAmount.value || 0) * 100)
    : Math.round(Number(widgetMap.customerOutstanding?.upcomingAmount || 0) * 100);
  const liveUpcomingCount = Number(
    widgetMap.upcomingSalesAmount?.count ?? widgetMap.customerOutstanding?.upcomingCount ?? 0
  );
  const liveDuePaise = widgetMap.dueSalesAmount?.value !== undefined
    ? Math.round(Number(widgetMap.dueSalesAmount.value || 0) * 100)
    : Math.round(Number(widgetMap.customerOutstanding?.overdueAmount || 0) * 100);
  const liveDueCount = Number(
    widgetMap.dueSalesAmount?.count ?? widgetMap.customerOutstanding?.overdueCount ?? metrics.overdueInvoicesCount ?? 0
  );
  const liveVendorOutstandingPaise = widgetMap.vendorOutstanding?.value !== undefined
    ? Math.round(Number(widgetMap.vendorOutstanding.value || 0) * 100)
    : metrics.vendorOutstandingPaise;

  const monthlyIncomeExpenseData = useMemo(() => {
    const liveSeries = liveAnalytics?.monthlyIncomeExpense;
    if (Array.isArray(liveSeries) && liveSeries.length > 0) {
      return liveSeries.map((m) => ({
        month: m.month.slice(5),
        income: Number(m.income || 0),
        upcoming: Number(m.upcoming || 0),
        due: Number(m.due || 0),
        expenses: Number(m.expense || 0),
      }));
    }
    return metrics.monthlyChart;
  }, [liveAnalytics, metrics.monthlyChart]);

  const [stockMetric, setStockMetric] = useState('qtyQuintals'); // 'qtyQuintals' | 'sharePercent'
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('ALL');

  useEffect(() => {
    dispatch(fetchWarehousesThunk());
    dispatch(fetchStockOverviewThunk({ pageSize: 100 }));
    dispatch(fetchStockByWarehouseThunk({ pageSize: 100, nonZeroOnly: 'true' }));
    dispatch(fetchActivityLogsThunk({ pageSize: 6 }));
  }, [dispatch]);

  const handleWarehouseChange = (nextWh) => {
    setSelectedWarehouseId(nextWh);
    if (nextWh === 'ALL') {
      dispatch(fetchStockByWarehouseThunk({ pageSize: 100, nonZeroOnly: 'true' }));
    } else {
      dispatch(fetchStockByWarehouseThunk({ warehouseId: nextWh, pageSize: 100, nonZeroOnly: 'true' }));
    }
  };

  const palette = isDark ? CATEGORY_PALETTE_DARK : CATEGORY_PALETTE;
  const cPrimary = isDark ? '#EEE9DF' : '#2C3B4D';
  const cTruffle = '#A35139';
  const cFlame = '#FFB162';

  // Build real Stock by Category data (filtered by selected godown when chosen)
  const { stockByCategory, liveTotalStockKg, filteredStockKg } = useMemo(() => {
    const allKg = stockOverview.reduce((s, r) => s + Math.max(0, Number(r.totalKg ?? r.quantityKg ?? 0)), 0);
    const map = new Map();
    let totalKgFiltered = 0;

    if (selectedWarehouseId !== 'ALL' && byWarehouse.length > 0) {
      for (const row of byWarehouse) {
        if (row.warehouseId !== selectedWarehouseId) continue;
        const kg = Number(row.quantityKg ?? 0);
        if (!Number.isFinite(kg) || kg <= 0) continue;
        totalKgFiltered += kg;
        const catName = row.product?.category?.name || row.category?.name || 'Uncategorized';
        const existing = map.get(catName) || { category: catName, qtyKg: 0, varietyCount: 0 };
        existing.qtyKg += kg;
        existing.varietyCount += 1;
        map.set(catName, existing);
      }
    } else if (selectedWarehouseId === 'ALL') {
      for (const row of stockOverview) {
        const kg = Number(row.totalKg ?? row.quantityKg ?? 0);
        if (!Number.isFinite(kg) || kg <= 0) continue;
        totalKgFiltered += kg;
        const catName = row.category?.name || 'Uncategorized';
        const existing = map.get(catName) || { category: catName, qtyKg: 0, varietyCount: 0 };
        existing.qtyKg += kg;
        existing.varietyCount += 1;
        map.set(catName, existing);
      }
    }

    const items = Array.from(map.values())
      .map((entry) => ({
        category: entry.category,
        qtyKg: Number(entry.qtyKg.toFixed(1)),
        qtyQuintals: Number((entry.qtyKg / 100).toFixed(2)),
        sharePercent: totalKgFiltered > 0 ? Number(((entry.qtyKg / totalKgFiltered) * 100).toFixed(1)) : 0,
        varietyCount: entry.varietyCount,
      }))
      .sort((a, b) => b.qtyKg - a.qtyKg);

    return {
      stockByCategory: items,
      liveTotalStockKg: allKg,
      filteredStockKg: totalKgFiltered,
    };
  }, [stockOverview, byWarehouse, selectedWarehouseId]);

  const selectedWarehouseName = useMemo(() => {
    if (selectedWarehouseId === 'ALL') return 'All Godowns';
    return warehouses.find((w) => w.id === selectedWarehouseId)?.name || 'Selected Godown';
  }, [selectedWarehouseId, warehouses]);

  // Build real Low-Stock Alerts sorted most-critical first, capped to LOW_STOCK_LIMIT
  const { topLowStock, totalLowStockCount } = useMemo(() => {
    const alerts = [];
    for (const row of stockOverview) {
      const totalKg = Number(row.totalKg ?? row.quantityKg ?? 0);
      const minStockKg = Number(row.minStockKg ?? 0);
      const isLow = Boolean(row.isLowStock) || (minStockKg > 0 && totalKg < minStockKg);
      if (!isLow) continue;

      const ratio = minStockKg > 0 ? Math.max(0, Math.min(1, totalKg / minStockKg)) : 0;
      alerts.push({
        id: row.productId || row.id || row.productCode,
        name: row.productName || row.name || 'Unnamed Variety',
        category: row.category?.name || '',
        qtyKg: totalKg,
        minStockKg,
        ratio,
        percent: Math.round(ratio * 100),
      });
    }

    alerts.sort((a, b) => a.ratio - b.ratio || a.qtyKg - b.qtyKg);
    return {
      topLowStock: alerts.slice(0, LOW_STOCK_LIMIT),
      totalLowStockCount: alerts.length,
    };
  }, [stockOverview]);

  // Normalize live Activity Logs (supports backend Prisma shape and legacy fields)
  const activityLogs = useMemo(
    () =>
      (rawActivityLogs || []).slice(0, 6).map((log) => {
        const title = log.details || formatActionLabel(log.action);
        const entity = log.details ? '' : formatEntityLabel(log.entityType);
        const actor = log.user?.name || log.userName || 'System';
        const ts = log.createdAt || log.timestamp;
        return {
          id: log.id,
          title,
          entity,
          actor,
          timestamp: ts,
          dotClass: getActionDotClass(log.action),
        };
      }),
    [rawActivityLogs]
  );

  const displayedTotalStockKg = stockOverview.length > 0 ? liveTotalStockKg : Number(metrics.totalStockKg || 0);

  return (
    <div className="space-y-5">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Total Purchases (FY 26-27)" value={formatCompactINR(livePurchasesPaise)} subtext={formatINR(livePurchasesPaise)} icon={LuShoppingCart} to="/purchases?status=Approved" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Sales Income (Received)" value={formatCompactINR(liveSalesReceivedPaise)} subtext={`Billed: ${formatCompactINR(liveSalesBilledPaise)} • Profit only on receipt`} icon={LuFileText} to="/sales/invoices?status=Paid" tone="success" /></StaggerItem>
        <StaggerItem><StatCard label="Upcoming Payment" value={formatCompactINR(liveUpcomingPaise)} subtext={`${liveUpcomingCount} invoice${liveUpcomingCount === 1 ? '' : 's'} not yet due`} icon={LuUsers} to="/sales/invoices?status=Issued" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="Due Amount (Overdue)" value={formatCompactINR(liveDuePaise)} subtext={`${liveDueCount} overdue invoice${liveDueCount === 1 ? '' : 's'} past due date`} icon={LuTriangleAlert} to="/sales/invoices?status=Overdue" tone="danger" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Vendor Outstanding" value={formatCompactINR(liveVendorOutstandingPaise)} subtext={`${metrics.pendingVendorPaymentsCount} unpaid/overdue bills`} icon={LuWallet} to="/purchases?paymentStatus=Unpaid" tone="danger" /></StaggerItem>
        <StaggerItem><StatCard label="Today's Cash & Bank" value={formatCompactINR(metrics.todayReceiptsPaise + metrics.todayPaymentsPaise)} subtext={`In ${formatCompactINR(metrics.todayReceiptsPaise)} • Out ${formatCompactINR(metrics.todayPaymentsPaise)}`} to="/accounting/books" tone="success" /></StaggerItem>
        <StaggerItem><StatCard label="Stock Available" value={`${(displayedTotalStockKg / 100).toFixed(1)} Qtl`} subtext={stockOverview.length > 0 ? `${stockByCategory.length} stocked categories` : formatCompactINR(metrics.totalStockValuePaise)} icon={LuPackage} to="/inventory/stock" tone="default" /></StaggerItem>
        <StaggerItem><StatCard label="Pending Pickups & Approvals" value={`${metrics.pendingPickupsCount} / ${metrics.pendingApprovalsTotal}`} subtext="Pickups • Approvals inbox" icon={LuCircleCheck} to="/approvals" tone="warning" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StaggerItem>
          <Card title="Monthly Received Income vs Expenses (₹)" subtitle="Unpaid sales excluded from income until payment is received">
            <AnimatedChartBox heightClass="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyIncomeExpenseData}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.22} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<CurrencyTooltip />} cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(44,59,77,0.05)' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="income"
                    name="Received Income"
                    fill={cPrimary}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive
                    animationBegin={80}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                  <Bar
                    dataKey="upcoming"
                    name="Upcoming"
                    fill={cFlame}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive
                    animationBegin={160}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                  <Bar
                    dataKey="due"
                    name="Due (Overdue)"
                    fill="#C94A4A"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive
                    animationBegin={220}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                  <Bar
                    dataKey="expenses"
                    name="Expenses"
                    fill={cTruffle}
                    radius={[5, 5, 0, 0]}
                    isAnimationActive
                    animationBegin={280}
                    animationDuration={CHART_ANIM.barDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </BarChart>
              </ResponsiveContainer>
            </AnimatedChartBox>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card title="Sales & Purchase Trend (₹)">
            <AnimatedChartBox heightClass="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.monthlyChart}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.22} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                  <Tooltip content={<CurrencyTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line
                    type="monotone"
                    dataKey="sales"
                    name="Sales"
                    stroke={cPrimary}
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 6, strokeWidth: 2 }}
                    isAnimationActive
                    animationBegin={100}
                    animationDuration={CHART_ANIM.lineDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                  <Line
                    type="monotone"
                    dataKey="purchases"
                    name="Purchases"
                    stroke={cFlame}
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 6, strokeWidth: 2 }}
                    isAnimationActive
                    animationBegin={260}
                    animationDuration={CHART_ANIM.lineDuration}
                    animationEasing={CHART_ANIM.easing}
                  />
                </LineChart>
              </ResponsiveContainer>
            </AnimatedChartBox>
          </Card>
        </StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <StaggerItem className="flex">
          <Card
            title="Stock by Category"
            subtitle={
              stockByCategory.length > 0
                ? `${(filteredStockKg / 100).toFixed(1)} Qtl • ${selectedWarehouseName}`
                : selectedWarehouseName
            }
            className="w-full flex flex-col"
            bodyClassName="p-4 pt-3 flex-1 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <select
                value={selectedWarehouseId}
                onChange={(e) => handleWarehouseChange(e.target.value)}
                aria-label="Filter stock by godown"
                className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-surface-alt/50 px-2.5 text-[11px] font-medium text-main focus:outline-none focus:ring-2 focus:ring-accent/30 cursor-pointer"
              >
                <option value="ALL">All Godowns</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <div className="inline-flex shrink-0 rounded-lg border border-border bg-surface-alt/60 p-0.5 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() => setStockMetric('qtyQuintals')}
                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                    stockMetric === 'qtyQuintals'
                      ? 'bg-surface text-main shadow-xs'
                      : 'text-muted hover:text-main'
                  }`}
                >
                  Qtl
                </button>
                <button
                  type="button"
                  onClick={() => setStockMetric('sharePercent')}
                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                    stockMetric === 'sharePercent'
                      ? 'bg-surface text-main shadow-xs'
                      : 'text-muted hover:text-main'
                  }`}
                >
                  %
                </button>
              </div>
            </div>

            {stockLoading && stockByCategory.length === 0 ? (
              <div className="flex-1 min-h-60 flex items-center justify-center text-xs text-muted">
                Loading live stock...
              </div>
            ) : stockByCategory.length === 0 ? (
              <div className="flex-1 min-h-60 flex flex-col items-center justify-center gap-2 text-center px-4">
                <LuPackage className="h-8 w-8 text-muted/60" />
                <p className="text-xs font-medium text-main">
                  No stock in {selectedWarehouseId === 'ALL' ? 'any godown yet' : selectedWarehouseName}
                </p>
                <p className="text-[11px] text-muted">Select another godown or deliver a pickup to see live balances.</p>
              </div>
            ) : (
              <AnimatedChartBox heightClass="flex-1 min-h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    key={`${selectedWarehouseId}-${stockMetric}`}
                    data={stockByCategory}
                    layout="vertical"
                    margin={{ top: 4, right: 14, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} strokeOpacity={0.2} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 10 }}
                      tickFormatter={(v) => (stockMetric === 'sharePercent' ? `${v}%` : `${v}`)}
                    />
                    <YAxis
                      dataKey="category"
                      type="category"
                      width={86}
                      interval={0}
                      tick={{ fontSize: 10.5 }}
                    />
                    <Tooltip
                      content={<StockCategoryTooltip />}
                      cursor={{ fill: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(44,59,77,0.05)' }}
                    />
                    <Bar
                      dataKey={stockMetric}
                      name={stockMetric === 'sharePercent' ? 'Share (%)' : 'Quintals'}
                      radius={[0, 6, 6, 0]}
                      barSize={18}
                      isAnimationActive
                      animationBegin={60}
                      animationDuration={850}
                      animationEasing={CHART_ANIM.easing}
                    >
                      {stockByCategory.map((entry, idx) => (
                        <Cell
                          key={entry.category}
                          fill={palette[idx % palette.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </AnimatedChartBox>
            )}
          </Card>
        </StaggerItem>

        <StaggerItem className="flex">
          <Card
            title="Low-Stock Alerts"
            subtitle={
              totalLowStockCount > 0
                ? totalLowStockCount > LOW_STOCK_LIMIT
                  ? `Showing top ${LOW_STOCK_LIMIT} of ${totalLowStockCount} critical varieties`
                  : `${totalLowStockCount} ${totalLowStockCount === 1 ? 'variety' : 'varieties'} below minimum level`
                : 'All stocked varieties healthy'
            }
            className="w-full flex flex-col"
            bodyClassName="p-4 flex-1 flex flex-col justify-between gap-3"
            action={
              <Link to="/inventory/stock?lowOnly=LOW" className="text-xs text-accent font-medium hover:underline whitespace-nowrap">
                View all
              </Link>
            }
          >
            {stockLoading && topLowStock.length === 0 ? (
              <div className="flex-1 min-h-56 flex items-center justify-center text-xs text-muted">
                Checking stock thresholds...
              </div>
            ) : topLowStock.length === 0 ? (
              <div className="flex-1 min-h-56 flex flex-col items-center justify-center gap-2 text-center px-4">
                <LuShieldCheck className="h-8 w-8 text-success/80" />
                <p className="text-xs font-semibold text-main">No low-stock alerts</p>
                <p className="text-[11px] text-muted">Every configured variety is currently above its minimum level.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {topLowStock.map((item, idx) => {
                  const isCritical = item.qtyKg <= 0 || item.percent < 35;
                  return (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.28, delay: idx * 0.05 }}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                        isCritical
                          ? 'border-danger/35 bg-danger-soft/30'
                          : 'border-warning/35 bg-warning-soft/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5 mb-2">
                        <div className="min-w-0">
                          <p
                            className="font-semibold text-main flex items-center gap-1.5 truncate"
                            title={item.name}
                          >
                            <LuTriangleAlert
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isCritical ? 'text-danger' : 'text-warning'
                              }`}
                            />
                            <span className="truncate">{item.name}</span>
                          </p>
                          <p className="text-[10.5px] text-muted pl-5 mt-0.5">
                            {item.category ? `${item.category} • ` : ''}Min: {item.minStockKg.toFixed(0)} KG
                          </p>
                        </div>
                        <Badge status={isCritical ? 'Low Stock' : 'Pending'} className="shrink-0 text-[10px]">
                          {item.qtyKg.toFixed(0)} KG
                        </Badge>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-alt/90">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.max(item.percent, item.qtyKg > 0 ? 4 : 0)}%` }}
                          transition={{ duration: 0.7, delay: 0.1 + idx * 0.05, ease: 'easeOut' }}
                          className={`h-full rounded-full ${isCritical ? 'bg-danger' : 'bg-warning'}`}
                        />
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}

            {totalLowStockCount > LOW_STOCK_LIMIT && (
              <Link
                to="/inventory/stock?lowOnly=LOW"
                className="mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-alt/60 px-3 py-2 text-[11px] font-semibold text-main hover:border-accent/50 hover:text-accent transition-colors"
              >
                View all {totalLowStockCount} low-stock alerts
                <LuArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </Card>
        </StaggerItem>

        <StaggerItem className="flex">
          <Card
            title="Recent Activity"
            subtitle="Live audit trail across modules"
            className="w-full flex flex-col"
            bodyClassName="p-4 flex-1 flex flex-col"
            action={
              <Link to="/admin/activity" className="text-xs text-accent font-medium hover:underline whitespace-nowrap">
                Full log
              </Link>
            }
          >
            {activityLoading && activityLogs.length === 0 ? (
              <div className="flex-1 min-h-56 flex items-center justify-center text-xs text-muted">
                Loading recent activity...
              </div>
            ) : activityLogs.length === 0 ? (
              <div className="flex-1 min-h-56 flex flex-col items-center justify-center gap-2 text-center px-4">
                <LuActivity className="h-8 w-8 text-muted/60" />
                <p className="text-xs font-medium text-main">No recent activity yet</p>
                <p className="text-[11px] text-muted">Actions performed in the ERP will appear here live.</p>
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {activityLogs.map((log, idx) => (
                  <motion.div
                    key={log.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.04 }}
                    className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0 text-xs"
                  >
                    <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${log.dotClass}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-main truncate">{log.title}</p>
                        {log.entity && (
                          <span className="rounded bg-surface-alt px-1.5 py-0.5 text-[9.5px] font-medium text-muted">
                            {log.entity}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-muted mt-0.5">
                        {log.actor} • {log.timestamp ? formatDateTime(log.timestamp) : '—'}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
