import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import {
  LuLandmark,
  LuWallet,
  LuUsers,
  LuReceipt,
  LuCircleCheck,
  LuArrowRight,
  LuFileText,
  LuCreditCard,
  LuNotebookPen,
  LuReceiptIndianRupee,
  LuClipboardCheck,
  LuScale,
  LuTrendingUp,
  LuTrendingDown,
  LuSparkles,
} from 'react-icons/lu';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { formatINR } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

function fmtRupees(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtCompactRupees(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)} K`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function RatioBar({ label, leftLabel, leftVal, rightLabel, rightVal, leftColor = 'bg-success', rightColor = 'bg-warning' }) {
  const total = Math.max(Number(leftVal || 0) + Number(rightVal || 0), 1);
  const leftPct = Math.round((Number(leftVal || 0) / total) * 100);
  const rightPct = Number(leftVal || 0) === 0 && Number(rightVal || 0) === 0 ? 0 : 100 - leftPct;
  const bothZero = Number(leftVal || 0) === 0 && Number(rightVal || 0) === 0;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-main">{label}</span>
        <span className="text-[11px] text-muted tabular-nums-slashed">
          {leftLabel}: <strong className="text-main">{fmtCompactRupees(leftVal)}</strong>
          {' · '}
          {rightLabel}: <strong className="text-main">{fmtCompactRupees(rightVal)}</strong>
        </span>
      </div>
      <div className="h-2.5 w-full rounded-full bg-surface-alt overflow-hidden flex border border-border/50">
        {bothZero ? (
          <div className="h-full w-full bg-surface-alt" />
        ) : (
          <>
            <div className={`h-full transition-all duration-500 ${leftColor}`} style={{ width: `${leftPct}%` }} />
            <div className={`h-full transition-all duration-500 ${rightColor}`} style={{ width: `${rightPct}%` }} />
          </>
        )}
      </div>
    </div>
  );
}

const QUICK_ACTIONS = [
  { label: 'Sales Invoice', to: '/sales/invoices/new', icon: LuFileText, tone: 'text-info bg-info/10 border-info/25' },
  { label: 'Record Receipt', to: '/receipts/new', icon: LuReceiptIndianRupee, tone: 'text-success bg-success/10 border-success/25' },
  { label: 'Vendor Payment', to: '/payments', icon: LuCreditCard, tone: 'text-warning bg-warning/10 border-warning/25' },
  { label: 'Add Expense', to: '/expenses', icon: LuWallet, tone: 'text-danger bg-danger/10 border-danger/25' },
  { label: 'Journal Voucher', to: '/accounting/vouchers', icon: LuNotebookPen, tone: 'text-accent bg-accent/10 border-accent/25' },
  { label: 'Bank Recon', to: '/bank/statements', icon: LuLandmark, tone: 'text-main bg-surface-alt border-border' },
];

export default function AccountantDashboardWidgets({ metrics, liveWidgets = [] }) {
  const fs = useSelector(selectFinancialStatements);
  const allUnreconciled = useSelector((state) =>
    state.salesFinance.receipts.filter((r) => !r.reconciled && r.status === 'Approved')
  );
  const receipts = allUnreconciled.slice(0, 5);

  const widgetMap = Object.fromEntries((liveWidgets || []).map((w) => [w.key, w]));

  // Live API values take priority; fallback gracefully to Redux selectors
  const cashRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.CASH);
  const hdfcRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.BANK_HDFC);
  const sbiRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.BANK_SBI);
  const cashBalFallback = ((cashRow?.closingDebitPaise || 0) - (cashRow?.closingCreditPaise || 0)) / 100;
  const bankBalFallback =
    (((hdfcRow?.closingDebitPaise || 0) - (hdfcRow?.closingCreditPaise || 0)) +
      ((sbiRow?.closingDebitPaise || 0) - (sbiRow?.closingCreditPaise || 0))) /
    100;

  const totalSales = Number(widgetMap.totalSales?.value ?? (metrics.totalSalesPaise || 0) / 100);
  const totalPurchases = Number(widgetMap.totalPurchases?.value ?? (metrics.totalPurchasesPaise || 0) / 100);
  const customerOutstanding = Number(
    widgetMap.customerOutstanding?.value ?? (metrics.customerOutstandingPaise || 0) / 100
  );
  const vendorOutstanding = Number(
    widgetMap.vendorOutstanding?.value ?? (metrics.vendorOutstandingPaise || 0) / 100
  );
  const todayCashWidget = widgetMap.todayCash;
  const todayBankWidget = widgetMap.todayBank;
  const pendingApprovals = Number(
    widgetMap.pendingApprovals?.value ?? metrics.pendingApprovalsTotal ?? 0
  );
  const overdueCount = Number(
    widgetMap.customerOutstanding?.overdueCount ?? metrics.overdueInvoicesCount ?? 0
  );
  const openVendorBills = Number(
    widgetMap.vendorOutstanding?.openCount ?? metrics.pendingVendorPaymentsCount ?? 0
  );
  const totalStockKg = Number(widgetMap.totalStock?.value ?? 0);

  return (
    <div className="space-y-4">
      {/* 1. Primary KPI Strip */}
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <StaggerItem>
          <StatCard
            label={todayCashWidget ? "Today's Cash Flow" : 'Cash-in-Hand'}
            value={fmtCompactRupees(todayCashWidget ? todayCashWidget.value : cashBalFallback)}
            subtext={
              todayCashWidget
                ? `In ${fmtRupees(todayCashWidget.inflow)} · Out ${fmtRupees(todayCashWidget.outflow)}`
                : fmtRupees(cashBalFallback)
            }
            icon={LuWallet}
            to="/accounting/books"
            tone="success"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label={todayBankWidget ? "Today's Bank Flow" : 'Total Bank Balances'}
            value={fmtCompactRupees(todayBankWidget ? todayBankWidget.value : bankBalFallback)}
            subtext={
              todayBankWidget
                ? `In ${fmtRupees(todayBankWidget.inflow)} · Out ${fmtRupees(todayBankWidget.outflow)}`
                : 'HDFC + SBI Current Accounts'
            }
            icon={LuLandmark}
            to="/bank/statements"
            tone="info"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Receivables (Customers)"
            value={fmtCompactRupees(customerOutstanding)}
            subtext={`${overdueCount} overdue invoice${overdueCount === 1 ? '' : 's'} · ${fmtRupees(customerOutstanding)}`}
            icon={LuUsers}
            to="/sales/invoices?status=Overdue"
            tone="warning"
          />
        </StaggerItem>
        <StaggerItem>
          <StatCard
            label="Payables (Vendors)"
            value={fmtCompactRupees(vendorOutstanding)}
            subtext={`${openVendorBills} bill${openVendorBills === 1 ? '' : 's'} open · ${fmtRupees(vendorOutstanding)}`}
            icon={LuReceipt}
            to="/payments"
            tone="danger"
          />
        </StaggerItem>
      </StaggerGrid>

      {/* 2. Quick Accounting Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {QUICK_ACTIONS.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="group flex items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5 text-xs font-semibold text-main shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-sm"
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${item.tone}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="truncate group-hover:text-accent transition-colors">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* 3. Financial Overview & Books Health */}
      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <StaggerItem className="lg:col-span-2">
          <Card
            title="Period Financial Snapshot"
            subtitle="Live comparison across revenue, procurement, and outstanding balances"
            action={
              <Link
                to="/accounting/statements"
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
              >
                Financial Statements <LuArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-border bg-surface-alt/50 p-3">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Total Sales</span>
                    <LuTrendingUp className="h-3.5 w-3.5 text-success" />
                  </div>
                  <p className="text-base font-extrabold text-main tabular-nums-slashed mt-1">
                    {fmtCompactRupees(totalSales)}
                  </p>
                  <p className="text-[10px] text-muted tabular-nums-slashed truncate">{fmtRupees(totalSales)}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface-alt/50 p-3">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Total Purchases</span>
                    <LuTrendingDown className="h-3.5 w-3.5 text-warning" />
                  </div>
                  <p className="text-base font-extrabold text-main tabular-nums-slashed mt-1">
                    {fmtCompactRupees(totalPurchases)}
                  </p>
                  <p className="text-[10px] text-muted tabular-nums-slashed truncate">{fmtRupees(totalPurchases)}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface-alt/50 p-3">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Net Trade Position</span>
                    <LuScale className="h-3.5 w-3.5 text-info" />
                  </div>
                  <p
                    className={`text-base font-extrabold tabular-nums-slashed mt-1 ${
                      totalSales - totalPurchases >= 0 ? 'text-success' : 'text-danger'
                    }`}
                  >
                    {fmtCompactRupees(totalSales - totalPurchases)}
                  </p>
                  <p className="text-[10px] text-muted">Sales minus purchases</p>
                </div>
                <div className="rounded-xl border border-border bg-surface-alt/50 p-3">
                  <div className="flex items-center justify-between text-[11px] text-muted">
                    <span>Available Stock</span>
                    <LuSparkles className="h-3.5 w-3.5 text-accent" />
                  </div>
                  <p className="text-base font-extrabold text-main tabular-nums-slashed mt-1">
                    {(totalStockKg / 100).toLocaleString('en-IN', { maximumFractionDigits: 1 })} Qtl
                  </p>
                  <p className="text-[10px] text-muted tabular-nums-slashed">
                    {totalStockKg.toLocaleString('en-IN', { maximumFractionDigits: 1 })} KG
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <RatioBar
                  label="Sales vs Purchases"
                  leftLabel="Sales"
                  leftVal={totalSales}
                  rightLabel="Purchases"
                  rightVal={totalPurchases}
                  leftColor="bg-success"
                  rightColor="bg-warning"
                />
                <RatioBar
                  label="Receivables vs Payables"
                  leftLabel="Receivable"
                  leftVal={customerOutstanding}
                  rightLabel="Payable"
                  rightVal={vendorOutstanding}
                  leftColor="bg-info"
                  rightColor="bg-danger"
                />
              </div>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card title="Books & Approvals Health" subtitle="Daily compliance checklist">
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-border bg-surface-alt/40 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <LuScale className="h-4 w-4 text-accent" />
                  <span className="font-medium text-main">Trial Balance</span>
                </div>
                <Badge status={fs.isBalanced ? 'Approved' : 'Error'} icon={LuCircleCheck}>
                  {fs.isBalanced ? 'Balanced' : 'Mismatch'}
                </Badge>
              </div>

              <Link
                to="/approvals"
                className="flex items-center justify-between rounded-lg border border-border bg-surface-alt/40 px-3 py-2.5 hover:border-accent/40 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <LuClipboardCheck className="h-4 w-4 text-warning" />
                  <span className="font-medium text-main">Pending Approvals</span>
                </div>
                <span className="font-bold text-accent tabular-nums-slashed">
                  {pendingApprovals} voucher{pendingApprovals === 1 ? '' : 's'}
                </span>
              </Link>

              <Link
                to="/bank/statements"
                className="flex items-center justify-between rounded-lg border border-border bg-surface-alt/40 px-3 py-2.5 hover:border-accent/40 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <LuLandmark className="h-4 w-4 text-info" />
                  <span className="font-medium text-main">Unreconciled Receipts</span>
                </div>
                <span className="font-bold text-main tabular-nums-slashed">
                  {allUnreconciled.length}
                </span>
              </Link>

              <div className="flex items-center justify-between rounded-lg border border-border bg-surface-alt/40 px-3 py-2.5">
                <span className="text-muted">Today&apos;s Receipts / Payments</span>
                <span className="tabular-nums-slashed font-semibold text-main">
                  {formatINR(metrics.todayReceiptsPaise)} / {formatINR(metrics.todayPaymentsPaise)}
                </span>
              </div>
            </div>
          </Card>
        </StaggerItem>
      </StaggerGrid>

      {/* 4. Receipts Awaiting Bank Reconciliation */}
      <Card
        title="Receipts Awaiting Bank Reconciliation"
        subtitle={
          allUnreconciled.length > 0
            ? `${allUnreconciled.length} approved receipt(s) pending bank match`
            : 'Reconciliation queue status'
        }
        action={
          <Link
            to="/bank/statements"
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
          >
            Open Bank Recon <LuArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      >
        {receipts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface-alt/30 py-8 px-4 text-center">
            <LuCircleCheck className="h-7 w-7 text-success mb-2" />
            <p className="text-xs font-semibold text-main">All caught up!</p>
            <p className="text-[11px] text-muted mt-0.5">
              No approved receipts are currently waiting for bank reconciliation.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {receipts.map((r) => (
              <Link
                key={r.id}
                to={`/receipts/${r.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs hover:bg-surface-alt/70 hover:border-accent/40 transition-all duration-150"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
                    <LuReceiptIndianRupee className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-main tabular-nums-slashed">{r.receiptNumber}</p>
                    <p className="text-[11px] text-muted truncate">
                      {r.mode} • {r.utr || r.rrn || 'Cash'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="font-bold text-main tabular-nums-slashed">{formatINR(r.amountPaise)}</span>
                  <Badge status="Not reconciled">Not reconciled</Badge>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
