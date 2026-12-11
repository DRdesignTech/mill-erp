import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { LuFileText, LuUsers, LuTriangleAlert } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { selectInvoiceBalances } from '@/store/selectors/erpSelectors';
import { formatCompactINR, formatINR, formatDate } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

export default function SalesExecDashboardWidgets({ metrics }) {
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const customers = useSelector(customersSelectors.selectAll);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const invBalances = useSelector(selectInvoiceBalances);

  const overdueList = invoices.filter((i) => invBalances[i.id]?.isOverdue).slice(0, 6);

  return (
    <div className="space-y-4">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StaggerItem><StatCard label="Total Sales (FY 26-27)" value={formatCompactINR(metrics.totalSalesPaise)} subtext={formatINR(metrics.totalSalesPaise)} icon={LuFileText} to="/sales/invoices" tone="success" /></StaggerItem>
        <StaggerItem><StatCard label="Customer Outstanding" value={formatCompactINR(metrics.customerOutstandingPaise)} subtext={`${customers.length} active customers`} icon={LuUsers} to="/customers" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Overdue Invoices" value={metrics.overdueInvoicesCount} subtext="Follow up for payment" icon={LuTriangleAlert} to="/sales/invoices?status=Overdue" tone="danger" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid>
        <StaggerItem>
          <Card title="Overdue Customer Invoices" action={<Link to="/sales/invoices/new" className="text-xs text-accent font-medium hover:underline">+ New Invoice</Link>} className="h-full">
            <div className="space-y-2">
              {overdueList.map((inv) => (
                <Link key={inv.id} to={`/sales/invoices/${inv.id}`} className="flex items-center justify-between rounded border border-border p-2.5 text-xs hover:bg-surface-alt transition-all duration-150 hover:translate-x-0.5">
                  <div>
                    <p className="font-bold">{inv.invoiceNumber} — {customersMap[inv.customerId]?.name}</p>
                    <p className="text-[11px] text-muted">Due: {formatDate(inv.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums-slashed">{formatINR(invBalances[inv.id]?.balancePaise || 0)}</span>
                    <Badge status="Overdue" />
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
