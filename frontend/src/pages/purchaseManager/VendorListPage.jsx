import { useMemo, useEffect, useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuUpload, LuEye, LuPencil, LuPower, LuPowerOff, LuRefreshCw, LuClipboardList } from 'react-icons/lu';
import {
  vendorsSelectors,
  fetchPartiesThunk,
  fetchVendorTypesThunk,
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
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';

export default function VendorListPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();
  const vendors = useSelector(vendorsSelectors.selectAll);
  const vendorTypes = useSelector((state) => state.masters.vendorTypes) || [];
  const balances = useSelector(selectVendorBalances);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ type: 'ALL', status: 'ALL', sortBy: 'name', sortDir: 'asc', pageSize: 12 });
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [deactivating, setDeactivating] = useState(false);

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
    if (r.status === 'Active') {
      setDeactivateReason('');
      setDeactivateTarget(r);
      return;
    }
    try {
      await dispatch(togglePartyActiveThunk({ id: r.id, activate: true })).unwrap();
      try { localStorage.removeItem(`vendor_deactivate_reason_${r.id}`); } catch {}
      dispatch(pushToast({ type: 'success', message: `${r.name} activated.` }));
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
                className={`!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5 ${r.status !== 'Active' ? '!cursor-not-allowed opacity-50' : ''}`}
                icon={LuPencil}
                aria-label="Edit vendor"
                title={r.status !== 'Active' ? 'Activate vendor to edit' : 'Edit'}
                onClick={() => {
                  if (r.status !== 'Active') return;
                  navigate(`/vendors/${r.id}/edit`);
                }}
              />
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={r.status === 'Active' ? LuPowerOff : undefined}
                aria-label={r.status === 'Active' ? 'Deactivate vendor' : 'Activate vendor'}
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
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                dispatch(fetchPartiesThunk({ type: 'VENDOR' }));
                dispatch(fetchVendorTypesThunk());
              }}
            >
              Refresh
            </Button>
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

      <Modal
        open={!!deactivateTarget}
        onClose={() => !deactivating && setDeactivateTarget(null)}
        title="Deactivate Vendor"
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
                try { localStorage.setItem(`vendor_deactivate_reason_${deactivateTarget.id}`, deactivateReason.trim()); } catch {}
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
              Deactivating <strong>{deactivateTarget.name}</strong> ({deactivateTarget.code}) will prevent new purchases, pickups, and payments with this vendor.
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
                placeholder="Enter reason (e.g., Business closed, quality issues, duplicate vendor)..."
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
