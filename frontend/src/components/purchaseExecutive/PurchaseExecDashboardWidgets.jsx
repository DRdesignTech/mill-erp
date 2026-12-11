import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { LuTruck, LuShoppingCart, LuFileSpreadsheet } from 'react-icons/lu';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

export default function PurchaseExecDashboardWidgets({ metrics }) {
  const currentUser = useSelector((state) => state.auth.currentUser);
  const pickups = useSelector((state) => state.pickups.pickups.filter((p) => p.status !== 'Delivered').slice(0, 6));
  const myPurchases = useSelector((state) => state.purchases.purchases.filter((p) => p.createdBy === currentUser?.id));

  return (
    <div className="space-y-4">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StaggerItem><StatCard label="Active Pickups" value={metrics.pendingPickupsCount} subtext="Pending / Picked Up / In Transit" icon={LuTruck} to="/pickups" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="My Purchase Entries" value={myPurchases.length} subtext="Manual & Excel entries" icon={LuShoppingCart} to="/purchases" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Excel Uploads Pending" value={metrics.pendingImportsCount} subtext="Ready for mapping or review" icon={LuFileSpreadsheet} to="/purchase-imports" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid>
        <StaggerItem>
      <Card title="Open Market Pickups" action={<Link to="/pickups/new" className="text-xs text-accent font-medium hover:underline">+ Schedule Pickup</Link>}>
        <div className="space-y-2">
          {pickups.map((pk) => (
            <Link key={pk.id} to={`/pickups/${pk.id}`} className="flex items-center justify-between rounded border border-border p-2.5 text-xs hover:bg-surface-alt transition-all duration-150 hover:translate-x-0.5">
              <div>
                <p className="font-bold">{pk.pickupNumber} — {pk.productName}</p>
                <p className="text-[11px] text-muted">{pk.pickupPerson} • {pk.vehicleNumber}</p>
              </div>
              <Badge status={pk.status} />
            </Link>
          ))}
        </div>
      </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
