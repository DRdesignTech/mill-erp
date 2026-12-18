import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { LuShoppingCart, LuFileSpreadsheet, LuCircleCheck, LuWallet } from 'react-icons/lu';
import { formatCompactINR, formatINR } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

export default function PurchaseManagerDashboardWidgets({ metrics }) {
  const batches = useSelector((state) => state.purchaseImports.batches);
  const legacyImports = useSelector((state) => state.purchases.excelImports);
  const imports = (batches?.length
    ? batches.flatMap((b) => b.files || [])
    : legacyImports
  ).slice(0, 5);

  return (
    <div className="space-y-4">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Total Purchases" value={formatCompactINR(metrics.totalPurchasesPaise)} subtext={formatINR(metrics.totalPurchasesPaise)} icon={LuShoppingCart} to="/purchases" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Pending Purchase Approvals" value={metrics.pendingPurchaseApprovalsCount} subtext="Awaiting manager/owner sign-off" icon={LuCircleCheck} to="/approvals" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="Excel Batches to Review" value={metrics.pendingImportsCount} subtext="Needs mapping or review" icon={LuFileSpreadsheet} to="/purchase-imports" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Vendor Outstanding" value={formatCompactINR(metrics.vendorOutstandingPaise)} subtext="Net payable to mandi vendors" icon={LuWallet} to="/vendors" tone="danger" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid>
        <StaggerItem>
          <Card title="Recent Excel Purchase Uploads" action={<Link to="/purchase-imports/new" className="text-xs text-accent font-medium hover:underline">+ Upload New Excel</Link>} className="h-full">
            <div className="space-y-2">
              {imports.map((imp) => (
                <Link
                  key={imp.id}
                  to={imp.status === 'Needs Mapping' ? `/purchase-imports/${imp.id}/mapping` : `/purchase-imports/${imp.id}/review`}
                  className="flex items-center justify-between rounded border border-border p-2.5 text-xs hover:bg-surface-alt transition-all duration-150 hover:translate-x-0.5"
                >
                  <div>
                    <p className="font-bold text-main">{imp.fileName}</p>
                    <p className="text-[11px] text-muted">{imp.rows?.length || 0} rows extracted</p>
                  </div>
                  <Badge status={imp.status} />
                </Link>
              ))}
            </div>
          </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
