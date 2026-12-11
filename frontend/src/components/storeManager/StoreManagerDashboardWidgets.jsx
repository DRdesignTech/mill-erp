import { useSelector } from 'react-redux';
import { Link } from 'react-router';
import { LuPackage, LuTriangleAlert, LuTruck, LuArrowRightLeft } from 'react-icons/lu';
import { selectStockData } from '@/store/selectors/erpSelectors';
import { formatCompactINR } from '@/utils/formatters';
import StatCard from '@/components/shared/StatCard';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import { StaggerGrid, StaggerItem } from '@/components/ui/Motion';

export default function StoreManagerDashboardWidgets({ metrics }) {
  const stockData = useSelector(selectStockData);
  const recentMovements = stockData.movementsList.slice(0, 6);

  return (
    <div className="space-y-4">
      <StaggerGrid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StaggerItem><StatCard label="Total Stock (Quintals)" value={`${(metrics.totalStockKg / 100).toFixed(1)} Qtl`} subtext={formatCompactINR(metrics.totalStockValuePaise)} icon={LuPackage} to="/inventory/stock" tone="info" /></StaggerItem>
        <StaggerItem><StatCard label="Low-Stock Varieties" value={metrics.lowStockItems.length} subtext="Action needed" icon={LuTriangleAlert} to="/inventory/stock?lowOnly=LOW" tone="danger" /></StaggerItem>
        <StaggerItem><StatCard label="Incoming Pickups" value={metrics.pendingPickupsCount} subtext="Expected at godowns" icon={LuTruck} to="/pickups" tone="warning" /></StaggerItem>
        <StaggerItem><StatCard label="Recent Movements" value={stockData.movementsList.length} subtext="Inward, outward & dispatches" icon={LuArrowRightLeft} to="/inventory/movements" /></StaggerItem>
      </StaggerGrid>

      <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StaggerItem>
        <Card title="Low-Stock Alerts" action={<Link to="/inventory/stock?lowOnly=LOW" className="text-xs text-accent hover:underline">View all</Link>}>
          <div className="space-y-2">
            {metrics.lowStockItems.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded border border-danger/30 bg-danger-soft/20 p-2.5 text-xs">
                <span className="font-bold">{p.name}</span>
                <Badge status="Low Stock">{p.qtyKg.toFixed(1)} / {p.minStockKg} KG</Badge>
              </div>
            ))}
          </div>
        </Card>
        </StaggerItem>

        <StaggerItem>
        <Card title="Latest Stock Movements" action={<Link to="/inventory/movements" className="text-xs text-accent hover:underline">All movements</Link>}>
          <div className="space-y-2">
            {recentMovements.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded border border-border p-2.5 text-xs">
                <div>
                  <p className="font-bold">{m.type} • {m.reference}</p>
                  <p className="text-[11px] text-muted">{m.remarks}</p>
                </div>
                <span className={`font-bold tabular-nums-slashed ${m.deltaKg >= 0 ? 'text-success' : 'text-danger'}`}>
                  {m.deltaKg >= 0 ? `+${m.deltaKg.toFixed(1)}` : m.deltaKg.toFixed(1)} KG
                </span>
              </div>
            ))}
          </div>
        </Card>
        </StaggerItem>
      </StaggerGrid>
    </div>
  );
}
