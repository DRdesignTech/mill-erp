import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuPencil,
  LuBuilding2,
  LuStar,
  LuPower,
  LuPowerOff,
  LuRefreshCw,
  LuWarehouse,
  LuHash,
  LuMapPin,
  LuWeight,
  LuUserRound,
} from 'react-icons/lu';
import {
  warehousesSelectors,
  fetchWarehousesThunk,
  saveWarehouseThunk,
  makeWarehouseDefaultThunk,
  toggleWarehouseActiveThunk,
} from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { inventoryService } from '@/services/inventoryService';
import { selectStockData } from '@/store/selectors/erpSelectors';
import { fetchStockOverviewThunk } from '@/store/thunks/inventoryThunks';
import { pushToast } from '@/store/actions';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function WarehousesPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const stockData = useSelector(selectStockData);
  const [warehouseStockMap, setWarehouseStockMap] = useState({});
  const [open, setOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', location: '', capacityKg: 200000, managerName: 'Santosh Jadhav', status: 'Active' });
  const [saving, setSaving] = useState(false);

  const loadWarehouseStocks = async () => {
    try {
      const res = await inventoryService.fetchStockLedger({ pageSize: 100 });
      const map = {};
      for (const m of res.items || []) {
        const whId = m.warehouseId || m.warehouse?.id;
        if (!whId) continue;
        map[whId] = (map[whId] || 0) + Number(m.quantityKg ?? m.qtyKg ?? 0);
      }
      setWarehouseStockMap(map);
    } catch {
      // keep fallback
    }
  };

  useEffect(() => {
    dispatch(fetchWarehousesThunk());
    loadWarehouseStocks();
    masterService.lookupWarehouses().catch(() => {});
  }, [dispatch]);

  const getWarehouseStockKg = (whId) => {
    if (Object.prototype.hasOwnProperty.call(warehouseStockMap, whId)) {
      return warehouseStockMap[whId];
    }
    return Object.values(stockData.byProductWarehouse)
      .filter((x) => x.warehouseId === whId)
      .reduce((s, x) => s + x.qtyKg, 0);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const saved = await dispatch(saveWarehouseThunk({ ...form, capacityKg: Number(form.capacityKg) || 100000 })).unwrap();
      dispatch(pushToast({ type: 'success', message: `${saved.name} saved.` }));
      setOpen(false);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save godown.' }));
    } finally {
      setSaving(false);
    }
  };

  const [defaultTarget, setDefaultTarget] = useState(null);
  const [defaultSaving, setDefaultSaving] = useState(false);

  const confirmMakeDefault = async () => {
    if (!defaultTarget) return;
    setDefaultSaving(true);
    try {
      await dispatch(makeWarehouseDefaultThunk(defaultTarget.id)).unwrap();
      dispatch(pushToast({ type: 'success', message: `${defaultTarget.name} set as default godown.` }));
      setDefaultTarget(null);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
    } finally {
      setDefaultSaving(false);
    }
  };

  const handleToggleStatus = async (wh) => {
    const activate = wh.status !== 'Active';
    setStatusSaving(true);
    try {
      await dispatch(toggleWarehouseActiveThunk({ id: wh.id, activate })).unwrap();
      dispatch(pushToast({ type: 'success', message: `${wh.name} ${activate ? 'activated' : 'deactivated'}.` }));
      setStatusTarget(null);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
    } finally {
      setStatusSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Warehouses & Godowns"
        subtitle="Manage mill godowns, storage capacity, and current occupancy"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                dispatch(fetchWarehousesThunk());
                loadWarehouseStocks(warehouses);
              }}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              icon={LuPlus}
              onClick={() => {
                setForm({ code: `WH-${String(warehouses.length + 1).padStart(2, '0')}`, name: '', location: '', capacityKg: 200000, managerName: 'Santosh Jadhav', status: 'Active' });
                setOpen(true);
              }}
            >
              Add Godown
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {warehouses.map((wh) => {
          const usedKg = getWarehouseStockKg(wh.id);
          const pct = Math.min(100, Math.round((usedKg / (wh.capacityKg || 1)) * 100));
          return (
            <Card
              key={wh.id}
              title={wh.name}
              subtitle={`${wh.code} • ${wh.location}`}
              action={
                <div className="flex items-center gap-1">
                  {wh.isDefault && <Badge status="Approved" label="Default" />}
                  <Badge status={wh.status} />
                </div>
              }
            >
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted inline-flex items-center gap-1"><LuBuilding2 className="h-3.5 w-3.5" /> In-Charge</span>
                  <span className="font-medium text-main">{wh.managerName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">Stored Stock</span>
                  <span className="font-bold tabular-nums-slashed">{usedKg.toFixed(3)} KG ({(usedKg / 100).toFixed(1)} Qtl)</span>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-muted mb-1">
                    <span>Utilization ({pct}%)</span>
                    <span>Cap: {(wh.capacityKg / 1000).toFixed(0)} Ton</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-surface-alt overflow-hidden">
                    <div className="h-full bg-secondary" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                {can('inventory.edit') && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      size="xs"
                      variant="outline"
                      icon={LuPencil}
                      onClick={() => {
                        setForm({ ...wh });
                        setOpen(true);
                      }}
                    >
                      Edit Godown
                    </Button>
                    {!wh.isDefault && wh.status === 'Active' && (
                      <Button size="xs" variant="ghost" icon={LuStar} onClick={() => setDefaultTarget(wh)}>
                        Make Default
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={wh.status === 'Active' ? LuPowerOff : undefined}
                      className={wh.status !== 'Active' ? 'border border-[#388E3C]/50 bg-[#388E3C]/10 text-[#2E7D32] hover:bg-[#388E3C]/20 font-semibold' : ''}
                      onClick={() => setStatusTarget(wh)}
                    >
                      {wh.status === 'Active' ? (
                        'Deactivate'
                      ) : (
                        <>
                          <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#388E3C] opacity-60" />
                            <LuPower className="relative h-3.5 w-3.5 text-[#2E7D32]" />
                          </span>
                          Activate
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={
          <span className="inline-flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-truffle/10 text-truffle">
              <LuWarehouse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>{form.id ? 'Edit Godown' : 'New Godown'}</span>
          </span>
        }
        subtitle="Add the storage details and assign an in-charge."
        size="sm"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <Input
            label={<><LuHash className="h-3.5 w-3.5 text-truffle" aria-hidden="true" /> Godown Code</>}
            required
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            placeholder="e.g. WH-01"
          />
          <Input
            label={<><LuWarehouse className="h-3.5 w-3.5 text-truffle" aria-hidden="true" /> Godown Name</>}
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Main Godown"
          />
          <Input
            label={<><LuMapPin className="h-3.5 w-3.5 text-truffle" aria-hidden="true" /> Location</>}
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="e.g. Mill Campus, MIDC Gondia"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={<><LuWeight className="h-3.5 w-3.5 text-truffle" aria-hidden="true" /> Capacity (KG)</>}
              type="number"
              min="0"
              value={form.capacityKg}
              onChange={(e) => setForm({ ...form, capacityKg: e.target.value })}
              placeholder="e.g. 200000"
            />
            <Input
              label={<><LuUserRound className="h-3.5 w-3.5 text-truffle" aria-hidden="true" /> In-Charge</>}
              value={form.managerName}
              onChange={(e) => setForm({ ...form, managerName: e.target.value })}
              placeholder="e.g. Santosh Jadhav"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(statusTarget)}
        onClose={() => !statusSaving && setStatusTarget(null)}
        title={statusTarget?.status === 'Active' ? 'Deactivate Godown' : 'Activate Godown'}
        subtitle="Review the godown details before confirming this status change."
        size="sm"
      >
        {statusTarget && (() => {
          const activating = statusTarget.status !== 'Active';
          const stockKg = getWarehouseStockKg(statusTarget.id);
          const blockReason = !activating && statusTarget.isDefault
            ? 'This is the default godown. Set another godown as default before deactivating it.'
            : !activating && stockKg > 0
            ? `This godown still has ${stockKg.toFixed(3)} KG in stock. Transfer the stock out before deactivating it.`
            : '';
          const StatusIcon = activating ? LuPower : LuPowerOff;

          return (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-3.5 py-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${activating ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                  <LuBuilding2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-main">{statusTarget.name}</p>
                  <p className="mt-0.5 text-xs text-muted">{statusTarget.code}{statusTarget.location ? ` - ${statusTarget.location}` : ''}</p>
                  <p className="mt-1 text-xs text-muted">Current status: <span className="font-medium text-main">{statusTarget.status}</span></p>
                </div>
              </div>

              <div className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${blockReason ? 'border-danger/30 bg-danger-soft text-danger' : 'border-border bg-surface/70 text-muted'}`}>
                <StatusIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>
                  {blockReason || (activating
                    ? 'Activating makes this godown available for inventory operations again.'
                    : 'Deactivating removes this godown from active inventory operations. You can activate it again later.')}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" disabled={statusSaving} onClick={() => setStatusTarget(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant={activating ? 'primary' : 'danger'}
                  icon={StatusIcon}
                  loading={statusSaving}
                  disabled={Boolean(blockReason)}
                  onClick={() => handleToggleStatus(statusTarget)}
                >
                  {activating ? 'Activate Godown' : 'Deactivate Godown'}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={!!defaultTarget}
        onClose={() => !defaultSaving && setDefaultTarget(null)}
        title="Set Default Godown"
        size="sm"
      >
        {defaultTarget && (
          <div className="space-y-3 text-xs">
            <p className="text-main">
              Are you sure you want to set <strong>{defaultTarget.name}</strong> ({defaultTarget.code}) as the default godown?
            </p>
            <div className="rounded-lg border border-sky-300 bg-sky-50/80 p-2.5 text-main">
              <strong>What this does:</strong> This godown will be automatically pre-selected as the primary storage location for new purchases, inward stock entries, and inventory operations.
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setDefaultTarget(null)} disabled={defaultSaving}>
                Cancel
              </Button>
              <Button type="button" onClick={confirmMakeDefault} loading={defaultSaving}>
                Confirm Make Default
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
