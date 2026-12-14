import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus } from 'react-icons/lu';
import { productsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { saveMovementThunk } from '@/store/slices/inventorySlice';
import { selectStockData } from '@/store/selectors/erpSelectors';
import { TODAY_ISO } from '@/utils/constants';
import { formatDate, convertToKg } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { addActivityLog, pushToast } from '@/store/actions';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import WeightInput from '@/components/shared/WeightInput';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function StockMovementsPage() {
  const dispatch = useDispatch();
  const stockData = useSelector(selectStockData);
  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const productsMap = useSelector(productsSelectors.selectEntities);
  const warehousesMap = useSelector(warehousesSelectors.selectEntities);
  const bagWeightKg = useSelector((state) => state.admin?.companySettings?.bagWeightKg || 50);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, resetFilters } = useTableFilters({ type: 'ALL', pageSize: 8 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ date: TODAY_ISO, movementType: 'Inward', productId: products[0]?.id || '', warehouseId: warehouses[0]?.id || 'wh-1', quantity: '5', unit: 'Quintal', reference: '', remarks: '' });
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return stockData.movementsList.filter((m) => {
      if (filters.type !== 'ALL' && m.type !== filters.type) return false;
      const pName = productsMap[m.productId]?.name || '';
      if (q && !pName.toLowerCase().includes(q) && !(m.reference || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stockData.movementsList, filters, productsMap]);

  const types = useMemo(() => [...new Set(stockData.movementsList.map((m) => m.type))], [stockData.movementsList]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!(Number(form.quantity) > 0)) return;
    setSaving(true);
    try {
      const qtyKg = convertToKg(form.quantity, form.unit, bagWeightKg);
      await dispatch(saveMovementThunk({ ...form, qtyKg, createdBy: currentUser?.id })).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Inventory', action: form.movementType, details: `${form.movementType} ${qtyKg.toFixed(3)} KG (${form.reference || 'manual'})` }));
      dispatch(pushToast({ type: 'success', message: `${form.movementType} movement recorded.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    alignCol({ key: 'type', label: 'Type', render: (r) => <Badge variant={r.deltaKg >= 0 ? 'success' : 'warning'} className={COMPACT_BADGE}>{r.type}</Badge> }),
    alignCol({ key: 'reference', label: 'Reference', cellClassName: 'tabular-nums-slashed font-medium' }),
    alignCol({ key: 'productId', label: 'Variety', render: (r) => renderTruncated(productsMap[r.productId]?.name || r.productId, 'max-w-[95px] xl:max-w-[165px]') }),
    alignCol({ key: 'warehouseId', label: 'Godown', render: (r) => renderTruncated(warehousesMap[r.warehouseId]?.name || r.warehouseId, 'max-w-[105px] xl:max-w-[180px]') }),
    alignCol({
      key: 'deltaKg',
      label: 'Qty (KG)',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => (
        <span className={`font-bold ${r.deltaKg >= 0 ? 'text-success' : 'text-danger'}`}>
          {r.deltaKg >= 0 ? `+${r.deltaKg.toFixed(1)}` : r.deltaKg.toFixed(1)} KG
        </span>
      ),
    }),
    alignCol({ key: 'remarks', label: 'Remarks', render: (r) => renderTruncated(r.remarks, 'max-w-[110px] xl:max-w-[190px]') }),
  ];

  return (
    <div>
      <PageHeader
        title="Inward, Outward & Sales Dispatch Ledger"
        subtitle="Complete audit of every stock addition and deduction across godowns"
        actions={<Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>Record Inward / Outward</Button>}
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search variety or voucher ref..." onReset={resetFilters}>
        <Select
          value={filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
          options={[{ value: 'ALL', label: 'All Types' }, ...types.map((t) => ({ value: t, label: t }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="movements"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-stock-movements"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Stock Movement" size="md">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Movement Type" options={['Inward', 'Outward', 'Dispatch']} value={form.movementType} onChange={(e) => setForm({ ...form, movementType: e.target.value })} />
            <Input label="Date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          <Select label="Product Variety" options={products.map((p) => ({ value: p.id, label: p.name }))} value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} />
          <Select label="Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} />
          <WeightInput quantity={form.quantity} unit={form.unit} onQuantityChange={(q) => setForm({ ...form, quantity: q })} onUnitChange={(u) => setForm({ ...form, unit: u })} required />
          <Input label="Reference / Slip #" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
          <Input label="Remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Movement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
