import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuTruck } from 'react-icons/lu';
import { transportersSelectors, saveTransporterThunk } from '@/store/slices/mastersSlice';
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
    setSaving(true);
    try {
      const vehicles = form.vehicles?.length
        ? form.vehicles
        : [{ vehicleNumber: (form.vehicleNumber || 'MH-35-XX-0001').toUpperCase(), type: 'Truck', capacityKg: 15000, driverName: form.driverName || 'Driver', driverMobile: form.mobile }];
      const saved = await dispatch(saveTransporterThunk({ ...form, vehicles })).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Transporters', action: 'Saved', details: `Saved transporter ${saved.name}` }));
      dispatch(pushToast({ type: 'success', message: `${saved.name} saved.` }));
      setOpen(false);
    } finally {
      setSaving(false);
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
      cellClassName: '!whitespace-normal',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.vehicles.map((v) => (
            <span key={v.vehicleNumber} className="inline-flex items-center gap-1 rounded bg-surface-alt border border-border px-1.5 py-0.5 text-[11px] whitespace-nowrap">
              <LuTruck className="h-3 w-3 text-muted shrink-0" /> {v.vehicleNumber} ({v.driverName})
            </span>
          ))}
        </div>
      ),
    }),
    trpCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    trpCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) =>
        can('vendors.edit') ? (
          <Button
            size="xs"
            variant="ghost"
            className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPencil}
            onClick={() => openModal(r)}
          >
            Edit
          </Button>
        ) : null,
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Transporters & Fleet"
        subtitle="Manage transport agencies, vehicles, and assigned drivers"
        actions={
          can('vendors.create') && (
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>
              Add Transporter
            </Button>
          )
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
          <Input label="Transporter Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            <Input label="Mobile" required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </div>
          {!form.id && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Primary Vehicle No." value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })} placeholder="MH-35-AB-1234" />
              <Input label="Driver Name" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} />
            </div>
          )}
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
