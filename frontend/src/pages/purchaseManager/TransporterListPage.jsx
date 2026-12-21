import { useState, useMemo, useEffect, useCallback } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuTruck, LuPower, LuPowerOff, LuLoader, LuRefreshCw, LuClipboardList } from 'react-icons/lu';
import {
  transportersSelectors,
  fetchPartiesThunk,
  saveTransporterThunk,
  togglePartyActiveThunk,
} from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { addActivityLog, pushToast } from '@/store/actions';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function TransporterListPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const transporters = useSelector(transportersSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ sortBy: 'name', sortDir: 'asc', pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', contactPerson: '', mobile: '', gstin: '', address: '', vehicleNumber: '', driverName: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Vehicles management modal
  const [vehiclesModalParty, setVehiclesModalParty] = useState(null);
  const [vehiclesByParty, setVehiclesByParty] = useState({});
  const [listVehiclesLoading, setListVehiclesLoading] = useState(false);
  const [vehiclesList, setVehiclesList] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehForm, setVehForm] = useState({ id: null, vehicleNumber: '', vehicleType: '12-Wheeler Truck', driverName: '', driverMobile: '' });
  const [vehSaving, setVehSaving] = useState(false);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'TRANSPORTER' }));
  }, [dispatch]);

  useEffect(() => {
    if (!transporters.length) return;
    let cancelled = false;
    setListVehiclesLoading(true);
    Promise.all(
      transporters.map((t) =>
        masterService
          .listPartyVehicles(t.id)
          .then((list) => [t.id, Array.isArray(list) ? list : []])
          .catch(() => [t.id, t.vehicles || []])
      )
    )
      .then((entries) => {
        if (!cancelled) {
          setVehiclesByParty(Object.fromEntries(entries));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setListVehiclesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [transporters]);

  const loadVehicles = useCallback(async (party) => {
    if (!party?.id || !/^[0-9a-f-]{36}$/i.test(party.id)) {
      setVehiclesList(party?.vehicles || []);
      return;
    }
    setVehiclesLoading(true);
    try {
      const list = await masterService.listPartyVehicles(party.id);
      setVehiclesList(Array.isArray(list) ? list : []);
    } catch {
      setVehiclesList(party?.vehicles || []);
    } finally {
      setVehiclesLoading(false);
    }
  }, []);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return transporters.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.vehicles.some((v) => v.vehicleNumber.toLowerCase().includes(q))
    );
  }, [transporters, filters.q]);

  const openModal = (t = null) => {
    setFormError('');
    if (t) {
      setForm({
        ...t,
        vehicleNumber: t.vehicles?.[0]?.vehicleNumber || '',
        driverName: t.vehicles?.[0]?.driverName || '',
      });
    } else {
      setForm({ name: '', contactPerson: '', mobile: '', gstin: '', address: '', vehicleNumber: '', driverName: '' });
    }
    setOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setFormError('');
    setSaving(true);
    try {
      const saved = await dispatch(saveTransporterThunk(form)).unwrap();
      if (!form.id && form.vehicleNumber.trim()) {
        try {
          await masterService.createPartyVehicle(saved.id, {
            vehicleNumber: form.vehicleNumber.trim().toUpperCase(),
            vehicleType: 'Truck',
            driverName: form.driverName?.trim() || undefined,
            driverMobile: form.mobile?.trim() || undefined,
          });
          dispatch(fetchPartiesThunk({ type: 'TRANSPORTER' }));
        } catch {
          // Vehicle can be added via Vehicles modal
        }
      }
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Transporters', action: 'Saved', details: `Saved transporter ${saved.name}` }));
      dispatch(pushToast({ type: 'success', message: `${saved.name} saved.` }));
      setOpen(false);
    } catch (err) {
      const fieldMsg = Array.isArray(err?.fields) && err.fields.length
        ? err.fields.map((f) => f.message).join(' • ')
        : '';
      const msg = fieldMsg || err?.message || 'Failed to save transporter.';
      setFormError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
    } finally {
      setSaving(false);
    }
  };

  const openVehiclesModal = (party) => {
    setVehiclesModalParty(party);
    setVehForm({ id: null, vehicleNumber: '', vehicleType: '12-Wheeler Truck', driverName: '', driverMobile: '' });
    loadVehicles(party);
  };

  const handleSaveVehicle = async (e) => {
    e.preventDefault();
    if (!vehiclesModalParty?.id || !vehForm.vehicleNumber.trim()) return;
    setVehSaving(true);
    try {
      const payload = {
        vehicleNumber: vehForm.vehicleNumber.trim().toUpperCase(),
        vehicleType: vehForm.vehicleType.trim() || 'Truck',
        driverName: vehForm.driverName.trim() || undefined,
        driverMobile: vehForm.driverMobile.trim() || undefined,
      };
      if (vehForm.id) {
        await masterService.updatePartyVehicle(vehiclesModalParty.id, vehForm.id, payload);
        dispatch(pushToast({ type: 'success', message: 'Vehicle updated.' }));
      } else {
        await masterService.createPartyVehicle(vehiclesModalParty.id, payload);
        dispatch(pushToast({ type: 'success', message: 'Vehicle added.' }));
      }
      setVehForm({ id: null, vehicleNumber: '', vehicleType: '12-Wheeler Truck', driverName: '', driverMobile: '' });
      await loadVehicles(vehiclesModalParty);
      dispatch(fetchPartiesThunk({ type: 'TRANSPORTER' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save vehicle.' }));
    } finally {
      setVehSaving(false);
    }
  };

  const handleDeactivateVehicle = async (vehicleId) => {
    if (!vehiclesModalParty?.id) return;
    try {
      await masterService.deactivatePartyVehicle(vehiclesModalParty.id, vehicleId);
      dispatch(pushToast({ type: 'success', message: 'Vehicle deactivated.' }));
      await loadVehicles(vehiclesModalParty);
      dispatch(fetchPartiesThunk({ type: 'TRANSPORTER' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to deactivate vehicle.' }));
    }
  };

  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [deactivating, setDeactivating] = useState(false);

  const handleToggleStatus = async (r) => {
    if (r.status === 'Active') {
      setDeactivateReason('');
      setDeactivateTarget(r);
      return;
    }
    try {
      await dispatch(togglePartyActiveThunk({ id: r.id, activate: true })).unwrap();
      try { localStorage.removeItem(`transporter_deactivate_reason_${r.id}`); } catch {}
      dispatch(pushToast({ type: 'success', message: `${r.name} activated.` }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
    }
  };

  const trpCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    trpCol({
      key: 'name',
      label: 'Transporter',
      sortable: true,
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.name, 'max-w-[115px] xl:max-w-[180px] 2xl:max-w-[220px]')}</span>,
    }),
    trpCol({
      key: 'contactPerson',
      label: 'Contact',
      render: (r) => renderTruncated(r.contactPerson, 'max-w-[95px] xl:max-w-[145px]'),
    }),
    trpCol({ key: 'mobile', label: 'Mobile', cellClassName: 'tabular-nums-slashed' }),
    trpCol({
      key: 'vehicles',
      label: 'Vehicles & Drivers',
      render: (r) => {
        if (listVehiclesLoading && !(r.id in vehiclesByParty)) {
          return <LuLoader className="h-3.5 w-3.5 animate-spin text-muted" />;
        }
        const list = vehiclesByParty[r.id] ?? r.vehicles ?? [];
        if (!list.length) return <span className="text-xs text-muted">—</span>;
        const summary = list
          .map((v) => `${v.vehicleType || v.type || v.vehicleNumber}${v.driverName ? ` (${v.driverName})` : ''}`)
          .join(' • ');
        return renderTruncated(summary, 'max-w-[140px] xl:max-w-[240px] 2xl:max-w-[360px]');
      },
    }),
    trpCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    trpCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) =>
        can('vendors.edit') ? (
          <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              variant="outline"
              className={`!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5 ${r.status !== 'Active' ? '!cursor-not-allowed opacity-50' : ''}`}
              icon={LuTruck}
              title={r.status !== 'Active' ? 'Activate transporter to manage vehicles' : 'Vehicles'}
              onClick={() => {
                if (r.status !== 'Active') return;
                openVehiclesModal(r);
              }}
            >
              Vehicles
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className={`!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5 ${r.status !== 'Active' ? '!cursor-not-allowed opacity-50' : ''}`}
              icon={LuPencil}
              title={r.status !== 'Active' ? 'Activate transporter to edit' : 'Edit'}
              onClick={() => {
                if (r.status !== 'Active') return;
                openModal(r);
              }}
            >
              Edit
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={r.status === 'Active' ? LuPowerOff : undefined}
              title={r.status === 'Active' ? 'Deactivate' : 'Activate'}
              onClick={() => handleToggleStatus(r)}
            >
              {r.status !== 'Active' && (
                <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#388E3C] opacity-60" />
                  <LuPower className="relative h-3.5 w-3.5 text-[#2E7D32]" />
                </span>
              )}
            </Button>
          </div>
        ) : null,
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Transporters & Fleet"
        subtitle="Manage transport agencies, vehicles, and assigned drivers"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => dispatch(fetchPartiesThunk({ type: 'TRANSPORTER' }))}
            >
              Refresh
            </Button>
            {can('vendors.create') && (
              <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>
                Add Transporter
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search transporter or vehicle number..." onReset={resetFilters} />
      <DataTable
        columns={columns}
        data={rows}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="transporters"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-transporters"
      />

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? 'Edit Transporter' : 'Add Transporter'} size="md">
        <form onSubmit={handleSave} className="space-y-3">
          {formError && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
              {formError}
            </div>
          )}
          <Input label="Transporter Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            <Input
              label="Mobile"
              required
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit mobile (e.g. 9822000000)"
              value={form.mobile}
              onChange={(e) => setForm({ ...form, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
            />
          </div>
          {!form.id && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Primary Vehicle No." value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })} placeholder="MH-35-AB-1234" />
              <Input label="Driver Name" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
            </div>
          )}
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(vehiclesModalParty)}
        onClose={() => setVehiclesModalParty(null)}
        title={`Manage Vehicles — ${vehiclesModalParty?.name || ''}`}
        size="md"
      >
        <div className="space-y-4">
          {vehiclesLoading ? (
            <p className="text-xs text-muted">Loading vehicles...</p>
          ) : vehiclesList.length === 0 ? (
            <p className="text-xs text-muted">No vehicles registered yet.</p>
          ) : (
            <div className="space-y-2">
              {vehiclesList.map((v) => (
                <div key={v.id || v.vehicleNumber} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-alt/40 px-3 py-2 text-xs">
                  <div>
                    <span className="font-bold text-main tabular-nums-slashed">{v.vehicleNumber}</span>
                    <span className="text-muted ml-2">{v.vehicleType || v.type || 'Truck'}</span>
                    {v.driverName && <span className="text-muted ml-2">• {v.driverName} ({v.driverMobile || '—'})</span>}
                  </div>
                  <div className="flex items-center gap-1">
                    <Badge status={v.isActive === false ? 'Inactive' : 'Active'} />
                    {v.id && v.isActive !== false && (
                      <>
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuPencil}
                          onClick={() =>
                            setVehForm({
                              id: v.id,
                              vehicleNumber: v.vehicleNumber || '',
                              vehicleType: v.vehicleType || '12-Wheeler Truck',
                              driverName: v.driverName || '',
                              driverMobile: v.driverMobile || '',
                            })
                          }
                        />
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuPowerOff}
                          onClick={() => handleDeactivateVehicle(v.id)}
                        />
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSaveVehicle} className="border-t border-border pt-3 space-y-3">
            <p className="text-xs font-semibold text-main">{vehForm.id ? 'Edit Vehicle' : 'Add New Vehicle'}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Vehicle Number"
                required
                value={vehForm.vehicleNumber}
                onChange={(e) => setVehForm({ ...vehForm, vehicleNumber: e.target.value.toUpperCase() })}
                placeholder="MH-35-AB-4412"
              />
              <Input
                label="Vehicle Type"
                value={vehForm.vehicleType}
                onChange={(e) => setVehForm({ ...vehForm, vehicleType: e.target.value })}
                placeholder="12-Wheeler Truck"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Driver Name"
                value={vehForm.driverName}
                onChange={(e) => setVehForm({ ...vehForm, driverName: e.target.value })}
              />
              <Input
                label="Driver Mobile"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit mobile (e.g. 9822000000)"
                value={vehForm.driverMobile}
                onChange={(e) => setVehForm({ ...vehForm, driverMobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
              />
            </div>
            <div className="flex justify-end gap-2">
              {vehForm.id && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setVehForm({ id: null, vehicleNumber: '', vehicleType: '12-Wheeler Truck', driverName: '', driverMobile: '' })}
                >
                  Cancel Edit
                </Button>
              )}
              <Button type="submit" loading={vehSaving}>
                {vehForm.id ? 'Update Vehicle' : 'Add Vehicle'}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      <Modal
        open={!!deactivateTarget}
        onClose={() => !deactivating && setDeactivateTarget(null)}
        title="Deactivate Transporter"
        size="sm"
      >
        {deactivateTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!deactivateReason.trim()) return;
              setDeactivating(true);
              try {
                await dispatch(togglePartyActiveThunk({ id: deactivateTarget.id, activate: false })).unwrap();
                try { localStorage.setItem(`transporter_deactivate_reason_${deactivateTarget.id}`, deactivateReason.trim()); } catch {}
                dispatch(pushToast({ type: 'success', message: `${deactivateTarget.name} deactivated.` }));
                setDeactivateTarget(null);
                setDeactivateReason('');
              } catch (err) {
                dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
              } finally {
                setDeactivating(false);
              }
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-main">
              Deactivating <strong>{deactivateTarget.name}</strong> will prevent assigning this transporter or its vehicles to new pickups and dispatches.
            </p>
            <div>
              <label className="mb-1 flex items-center gap-1.5 font-medium text-main">
                <LuClipboardList className="h-3.5 w-3.5 shrink-0 text-truffle" aria-hidden="true" />
                Reason for deactivation <span className="text-red-600">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={deactivateReason}
                onChange={(e) => setDeactivateReason(e.target.value)}
                placeholder="Enter reason (e.g., Contract ended, fleet unavailable, duplicate transporter)..."
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-main placeholder:text-muted focus:border-truffle focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setDeactivateTarget(null)} disabled={deactivating}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" loading={deactivating} disabled={!deactivateReason.trim()}>
                Confirm Deactivate
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
