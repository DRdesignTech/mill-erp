import { useSelector } from 'react-redux';
import { LuLandmark, LuWallet, LuUsers, LuReceipt, LuCircleCheck } from 'react-icons/lu';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { formatCompactINR, formatINR } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';
import { Link } from 'react-router';

export default function AccountantDashboardWidgets({ metrics }) {
  const fs = useSelector(selectFinancialStatements);
  const allUnreconciled = useSelector((state) => state.salesFinance.receipts.filter((r) => !r.reconciled && r.status === 'Approved'));
  const receipts = allUnreconciled.slice(0, 5);
  const cashRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.CASH);
  const hdfcRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.BANK_HDFC);
  const sbiRow = fs.trialRows.find((r) => r.id === ACCOUNT_IDS.BANK_SBI);

  const cashBal = (cashRow?.closingDebitPaise || 0) - (cashRow?.closingCreditPaise || 0);
  const bankBal = ((hdfcRow?.closingDebitPaise || 0) - (hdfcRow?.closingCreditPaise || 0)) + ((sbiRow?.closingDebitPaise || 0) - (sbiRow?.closingCreditPaise || 0));

  return (
    <div className="space-y-4">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Cash-in-Hand" value={formatCompactINR(cashBal)} subtext={formatINR(cashBal)} icon={LuWallet} to="/accounting/books" /></StaggerItem>
        <StaggerItem><StatCard label="Total Bank Balances" value={formatCompactINR(bankBal)} subtext="HDFC + SBI Current Accounts" icon={LuLandmark} to="/bank/statements" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Receivables (Customers)" value={formatCompactINR(metrics.customerOutstandingPaise)} subtext={`${metrics.overdueInvoicesCount} overdue invoices`} icon={LuUsers} to="/sales/invoices?status=Overdue" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="Payables (Vendors)" value={formatCompactINR(metrics.vendorOutstandingPaise)} subtext={`${metrics.pendingVendorPaymentsCount} bills due`} icon={LuReceipt} to="/payments" tone="danger" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StaggerItem>
        <Card title="Receipts Awaiting Bank Reconciliation" action={<Link to="/bank/statements" className="text-xs text-accent hover:underline">Open Bank Recon</Link>}>
          <div className="space-y-2">
            {receipts.map((r) => (
              <Link key={r.id} to={`/receipts/${r.id}`} className="flex items-center justify-between rounded border border-border p-2.5 text-xs hover:bg-surface-alt transition-all duration-150 hover:translate-x-0.5">
                <div>
                  <span className="font-bold">{r.receiptNumber}</span>
                  <span className="text-muted ml-2">{r.mode} • {r.utr || r.rrn || 'Cash'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold tabular-nums-slashed">{formatINR(r.amountPaise)}</span>
                  <Badge status="Not reconciled">Not reconciled</Badge>
                </div>
              </Link>
            ))}
          </div>
        </Card>
        </StaggerItem>

        <StaggerItem>
        <Card title="Books & Approvals Status">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span>Trial Balance Status</span>
              <Badge status={fs.isBalanced ? 'Approved' : 'Error'} icon={LuCircleCheck}>{fs.isBalanced ? 'Balanced' : 'Mismatch'}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span>Pending Approvals</span>
              <Link to="/approvals" className="font-bold text-accent hover:underline">{metrics.pendingApprovalsTotal} vouchers</Link>
            </div>
            <div className="flex items-center justify-between">
              <span>Today's Receipts / Payments</span>
              <span className="tabular-nums-slashed font-medium">{formatINR(metrics.todayReceiptsPaise)} / {formatINR(metrics.todayPaymentsPaise)}</span>
            </div>
          </div>
        </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
