import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuUpload, LuEye, LuPencil, LuPower, LuPowerOff, LuTags } from 'react-icons/lu';
import {
  vendorsSelectors,
  fetchPartiesThunk,
  fetchVendorTypesThunk,
  createVendorTypeThunk,
  updateVendorTypeThunk,
  togglePartyActiveThunk,
} from '@/store/slices/mastersSlice';
import { selectVendorBalances } from '@/store/selectors/erpSelectors';
import { VENDOR_TYPES } from '@/utils/constants';
import { formatINR } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function VendorListPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();
  const vendors = useSelector(vendorsSelectors.selectAll);
  const vendorTypes = useSelector((state) => state.masters.vendorTypes) || [];
  const balances = useSelector(selectVendorBalances);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ type: 'ALL', status: 'ALL', sortBy: 'name', sortDir: 'asc', pageSize: 12 });

  const [vtModalOpen, setVtModalOpen] = useState(false);
  const [vtEditing, setVtEditing] = useState(null);
  const [vtName, setVtName] = useState('');
  const [vtSaving, setVtSaving] = useState(false);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR' }));
    dispatch(fetchVendorTypesThunk());
  }, [dispatch]);

  const typeOptions = vendorTypes.length ? vendorTypes.map((t) => t.name) : VENDOR_TYPES;

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return vendors
      .map((v) => ({ ...v, outstandingPaise: balances[v.id]?.balancePaise || 0 }))
      .filter((v) => {
        if (filters.type !== 'ALL' && v.vendorType !== filters.type) return false;
        if (filters.status !== 'ALL' && v.status !== filters.status) return false;
        if (q && !v.name.toLowerCase().includes(q) && !(v.mobile || '').includes(q) && !(v.gstin || '').toLowerCase().includes(q)) return false;
        return true;
      });
  }, [vendors, balances, filters]);

  const handleToggleStatus = async (r) => {
    const activate = r.status !== 'Active';
    try {
      await dispatch(togglePartyActiveThunk({ id: r.id, activate })).unwrap();
      dispatch(pushToast({ type: 'success', message: `${r.name} ${activate ? 'activated' : 'deactivated'}.` }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
    }
  };

  const vndCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    vndCol({ key: 'code', label: 'Code', sortable: true, cellClassName: 'tabular-nums-slashed font-medium' }),
    vndCol({
      key: 'name',
      label: 'Vendor Name',
      sortable: true,
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.name, 'max-w-[76px] xl:max-w-[165px] 2xl:max-w-[210px]')}</span>,
    }),
    vndCol({
      key: 'vendorType',
      label: 'Type',
      sortable: true,
      render: (r) => renderTruncated(r.vendorType, 'max-w-[65px] xl:max-w-[135px]'),
    }),
    vndCol({
      key: 'contactPerson',
      label: 'Contact',
      render: (r) => renderTruncated(r.contactPerson, 'max-w-[65px] xl:max-w-[130px]'),
    }),
    vndCol({ key: 'mobile', label: 'Mobile', cellClassName: 'tabular-nums-slashed' }),
    vndCol({
      key: 'gstin',
      label: 'GSTIN',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => renderTruncated(r.gstin || '—', 'max-w-[68px] xl:max-w-[145px]'),
    }),
    vndCol({
      key: 'outstandingPaise',
      label: 'Payable Balance',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.outstandingPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + r.outstandingPaise, 0)),
    }),
    vndCol({
      key: 'status',
      label: 'Status',
      headerClassName: '!pl-3',
      cellClassName: '!pl-3',
      render: (r) => <Badge status={r.status} className={COMPACT_BADGE} />,
    }),
    vndCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuEye}
            aria-label="View vendor"
            title="View"
            onClick={() => navigate(`/vendors/${r.id}`)}
          />
          {can('vendors.edit') && (
            <>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuPencil}
                aria-label="Edit vendor"
                title="Edit"
                onClick={() => navigate(`/vendors/${r.id}/edit`)}
              />
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={r.status === 'Active' ? LuPowerOff : LuPower}
                aria-label={r.status === 'Active' ? 'Deactivate vendor' : 'Activate vendor'}
                title={r.status === 'Active' ? 'Deactivate' : 'Activate'}
                onClick={() => handleToggleStatus(r)}
              />
            </>
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Vendors & Mandi Suppliers"
        subtitle={`${vendors.length} registered grain suppliers, arhatiyas, and farmers`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('vendors.edit') && (
              <Button variant="outline" size="sm" icon={LuTags} onClick={() => { setVtEditing(null); setVtName(''); setVtModalOpen(true); }}>
                Vendor Types
              </Button>
            )}
            {can('vendors.import') && (
              <Button variant="outline" size="sm" icon={LuUpload} onClick={() => navigate('/vendors/import')}>
                Import Excel
              </Button>
            )}
            {can('vendors.create') && (
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/vendors/new')}>
                Add Vendor
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search vendor, mobile, GSTIN..." onReset={resetFilters}>
        <Select
          value={filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
          options={[{ value: 'ALL', label: 'All Vendor Types' }, ...typeOptions.map((t) => ({ value: t, label: t }))]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Active', label: 'Active' },
            { value: 'Inactive', label: 'Inactive' },
          ]}
        />
      </FilterBar>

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
        itemLabel="vendors"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) => navigate(`/vendors/${r.id}`)}
        showTotals
        exportFileName="mill-erp-vendors"
      />

      <Modal open={vtModalOpen} onClose={() => setVtModalOpen(false)} title="Manage Vendor Types" size="md">
        <div className="space-y-4">
          <div className="divide-y divide-border/60 text-xs max-h-60 overflow-y-auto">
            {vendorTypes.map((vt) => (
              <div key={vt.id} className="flex items-center justify-between py-2 gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-main">{vt.name}</span>
                  <Badge status={vt.isActive === false ? 'Inactive' : 'Active'} />
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="ghost"
                    icon={LuPencil}
                    onClick={() => {
                      setVtEditing(vt);
                      setVtName(vt.name);
                    }}
                  >
                    Rename
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    icon={vt.isActive === false ? LuPower : LuPowerOff}
                    onClick={async () => {
                      try {
                        await dispatch(updateVendorTypeThunk({ id: vt.id, isActive: vt.isActive === false })).unwrap();
                        dispatch(pushToast({ type: 'success', message: `${vt.name} updated.` }));
                      } catch (err) {
                        dispatch(pushToast({ type: 'error', message: err?.message || 'Update failed.' }));
                      }
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <form
            className="flex items-end gap-2 border-t border-border pt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!vtName.trim()) return;
              setVtSaving(true);
              try {
                if (vtEditing) {
                  await dispatch(updateVendorTypeThunk({ id: vtEditing.id, name: vtName.trim() })).unwrap();
                  dispatch(pushToast({ type: 'success', message: 'Vendor type renamed.' }));
                } else {
                  await dispatch(createVendorTypeThunk({ name: vtName.trim() })).unwrap();
                  dispatch(pushToast({ type: 'success', message: 'Vendor type created.' }));
                }
                setVtEditing(null);
                setVtName('');
              } catch (err) {
                dispatch(pushToast({ type: 'error', message: err?.message || 'Save failed.' }));
              } finally {
                setVtSaving(false);
              }
            }}
          >
            <div className="flex-1">
              <Input
                label={vtEditing ? `Rename "${vtEditing.name}"` : 'New Vendor Type'}
                required
                value={vtName}
                onChange={(e) => setVtName(e.target.value)}
                placeholder="e.g. Mandi Commission Agent"
              />
            </div>
            {vtEditing && (
              <Button type="button" variant="outline" onClick={() => { setVtEditing(null); setVtName(''); }}>
                Cancel
              </Button>
            )}
            <Button type="submit" loading={vtSaving}>
              {vtEditing ? 'Update' : 'Add'}
            </Button>
          </form>
        </div>
      </Modal>
    </div>
  );
}
