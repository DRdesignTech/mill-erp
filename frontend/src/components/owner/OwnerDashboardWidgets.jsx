import { useState, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { Link } from 'react-router';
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
} from 'recharts';
import {
  LuShoppingCart,
  LuFileText,
  LuUsers,
  LuWallet,
  LuCircleCheck,
  LuPackage,
  LuTriangleAlert,
} from 'react-icons/lu';
import { selectTheme } from '@/store/slices/authSlice';
import { formatCompactINR, formatINR, formatDateTime } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

const CHART_ANIM = {
  barDuration: 1000,
  lineDuration: 1200,
  easing: 'ease-out',
};

/** Reveals and mounts a chart when its section scrolls into view so slow animations are always visible. */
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

export default function OwnerDashboardWidgets({ metrics }) {
  const theme = useSelector(selectTheme);
  const activityLogs = useSelector((state) => state.admin.activityLogs.slice(0, 6));
  const isDark = theme === 'dark';

  // Chart series order: blue (palladian in dark), truffle, flame, oatmeal, info
  const cPrimary = isDark ? '#EEE9DF' : '#2C3B4D';
  const cTruffle = '#A35139';
  const cFlame = '#FFB162';

  return (
    <div className="space-y-5">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Total Purchases (FY 26-27)" value={formatCompactINR(metrics.totalPurchasesPaise)} subtext={formatINR(metrics.totalPurchasesPaise)} icon={LuShoppingCart} to="/purchases" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Total Sales (FY 26-27)" value={formatCompactINR(metrics.totalSalesPaise)} subtext={formatINR(metrics.totalSalesPaise)} icon={LuFileText} to="/sales/invoices" tone="success" /></StaggerItem>
        <StaggerItem><StatCard label="Customer Outstanding" value={formatCompactINR(metrics.customerOutstandingPaise)} subtext={`${metrics.overdueInvoicesCount} overdue invoices`} icon={LuUsers} to="/sales/invoices?status=Overdue" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="Vendor Outstanding" value={formatCompactINR(metrics.vendorOutstandingPaise)} subtext={`${metrics.pendingVendorPaymentsCount} unpaid/overdue bills`} icon={LuWallet} to="/purchases?paymentStatus=Overdue" tone="danger" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Today's Purchases & Sales" value={formatCompactINR(metrics.todayPurchasesPaise + metrics.todaySalesPaise)} subtext={`Pur ${formatCompactINR(metrics.todayPurchasesPaise)} • Sal ${formatCompactINR(metrics.todaySalesPaise)}`} to="/accounting/books" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Today's Cash & Bank" value={formatCompactINR(metrics.todayReceiptsPaise + metrics.todayPaymentsPaise)} subtext={`In ${formatCompactINR(metrics.todayReceiptsPaise)} • Out ${formatCompactINR(metrics.todayPaymentsPaise)}`} to="/accounting/books" tone="success" /></StaggerItem>
        <StaggerItem><StatCard label="Stock Available" value={`${(metrics.totalStockKg / 100).toFixed(1)} Qtl`} subtext={formatCompactINR(metrics.totalStockValuePaise)} icon={LuPackage} to="/inventory/stock" tone="default" /></StaggerItem>
        <StaggerItem><StatCard label="Pending Pickups & Approvals" value={`${metrics.pendingPickupsCount} / ${metrics.pendingApprovalsTotal}`} subtext="Pickups • Approvals inbox" icon={LuCircleCheck} to="/approvals" tone="warning" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StaggerItem>
        <Card title="Monthly Income vs Expenses (₹)">
          <AnimatedChartBox heightClass="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.monthlyChart}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip formatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="income"
                  name="Income (Sales)"
                  fill={cPrimary}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive
                  animationBegin={80}
                  animationDuration={CHART_ANIM.barDuration}
                  animationEasing={CHART_ANIM.easing}
                />
                <Bar
                  dataKey="expenses"
                  name="Purchases + Expenses"
                  fill={cTruffle}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive
                  animationBegin={220}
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
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip formatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="sales"
                  name="Sales"
                  stroke={cPrimary}
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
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

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <StaggerItem className="lg:col-span-1 flex">
        <Card
          title="Stock by Category (Quintals)"
          className="w-full flex flex-col"
          bodyClassName="pl-2 pr-4 pt-3 pb-3 flex-1 flex flex-col"
        >
          <AnimatedChartBox heightClass="flex-1 min-h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.stockByCategory} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis dataKey="category" type="category" width={72} interval={0} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar
                  dataKey="qtyQuintals"
                  name="Quintals"
                  fill={cPrimary}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive
                  animationBegin={100}
                  animationDuration={CHART_ANIM.barDuration}
                  animationEasing={CHART_ANIM.easing}
                />
              </BarChart>
            </ResponsiveContainer>
          </AnimatedChartBox>
        </Card>
        </StaggerItem>

        <StaggerItem className="flex">
        <Card
          title="Low-Stock Alerts"
          subtitle={`${metrics.lowStockItems.length} varieties below reorder level`}
          className="w-full"
          action={<Link to="/inventory/stock?lowOnly=LOW" className="text-xs text-accent font-medium hover:underline">View all</Link>}
        >
          <div className="space-y-2">
            {metrics.lowStockItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger-soft/30 px-3 py-2 text-xs">
                <div>
                  <p className="font-bold text-main flex items-center gap-1"><LuTriangleAlert className="h-3.5 w-3.5 text-danger" /> {item.name}</p>
                  <p className="text-[11px] text-muted">Min: {item.minStockKg.toFixed(0)} KG</p>
                </div>
                <Badge status="Low Stock">{item.qtyKg.toFixed(1)} KG</Badge>
              </div>
            ))}
          </div>
        </Card>
        </StaggerItem>

        <StaggerItem className="flex">
        <Card
          title="Recent Activity"
          className="w-full"
          action={<Link to="/admin/activity" className="text-xs text-accent font-medium hover:underline">Full log</Link>}
        >
          <div className="space-y-2.5">
            {activityLogs.map((log) => (
              <div key={log.id} className="border-b border-border/50 pb-2 last:border-0 text-xs">
                <p className="font-medium text-main">{log.details}</p>
                <p className="text-[11px] text-muted">{log.userName} • {formatDateTime(log.timestamp)}</p>
              </div>
            ))}
          </div>
        </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
