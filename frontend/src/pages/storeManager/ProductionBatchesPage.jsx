import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuFactory } from 'react-icons/lu';
import { productsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { saveProductionBatchThunk } from '@/store/slices/inventorySlice';
import { TODAY_ISO } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function ProductionBatchesPage() {
  const dispatch = useDispatch();
  const batches = useSelector((state) => state.inventory.productionBatches);
  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter } = useTableFilters({ pageSize: 8 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    date: TODAY_ISO,
    warehouseId: 'wh-1',
    rawProductId: 'prd-1',
    rawInputKg: '4000',
    finishedProductId: 'prd-5',
    finishedOutputKg: '2680',
    branKg: '320',
    huskKg: '600',
    brokenKg: '280',
    remarks: '',
  });
  const [saving, setSaving] = useState(false);

  const rawIn = Number(form.rawInputKg) || 0;
  const finOut = Number(form.finishedOutputKg) || 0;
  const bpTotal = (Number(form.branKg) || 0) + (Number(form.huskKg) || 0) + (Number(form.brokenKg) || 0);
  const wastageKg = Math.max(0, rawIn - finOut - bpTotal);
  const yieldPercent = rawIn > 0 ? Math.round((finOut / rawIn) * 1000) / 10 : 0;

  const handleSave = async (e) => {
    e.preventDefault();
    if (rawIn <= 0 || finOut <= 0) return;
    setSaving(true);
    try {
      const rawP = products.find((p) => p.id === form.rawProductId);
      const finP = products.find((p) => p.id === form.finishedProductId);
      const saved = await dispatch(
        saveProductionBatchThunk({
          date: form.date,
          warehouseId: form.warehouseId,
          rawProductId: form.rawProductId,
          rawProductName: rawP?.name,
          rawInputKg: rawIn,
          finishedProductId: form.finishedProductId,
          finishedProductName: finP?.name,
          finishedOutputKg: finOut,
          byProducts: [
            { productId: 'prd-30', name: 'Rice Bran (Konda)', qtyKg: Number(form.branKg) || 0 },
            { productId: 'prd-31', name: 'Paddy Husk (Bhusa)', qtyKg: Number(form.huskKg) || 0 },
            { productId: 'prd-32', name: 'Broken Rice (Kanki)', qtyKg: Number(form.brokenKg) || 0 },
          ],
          wastageKg,
          yieldPercent,
          status: 'Completed',
          remarks: form.remarks,
          createdBy: currentUser?.id,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Production', action: 'Completed', details: `Completed milling batch ${saved.batchNumber} (${yieldPercent}% yield)` }));
      dispatch(pushToast({ type: 'success', message: `Batch ${saved.batchNumber} recorded; raw & finished stock updated.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const colOpts = {
    cellClass: '!px-1 py-2 text-[13px] whitespace-nowrap align-middle',
    headClass: '!px-1 py-2.5 text-[13px] whitespace-nowrap',
  };
  const batchCol = (col) => alignCol(col, colOpts);

  const columns = [
    batchCol({ key: 'batchNumber', label: 'Batch #', cellClassName: 'tabular-nums-slashed', render: (r) => <span className="font-bold">{r.batchNumber}</span> }),
    batchCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    batchCol({ key: 'rawProductName', label: 'Raw Material', render: (r) => renderTruncated(r.rawProductName, 'max-w-[85px] xl:max-w-[145px]') }),
    batchCol({ key: 'rawInputKg', label: 'Input', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.rawInputKg).toFixed(0)} KG` }),
    batchCol({ key: 'finishedProductName', label: 'Finished', render: (r) => renderTruncated(r.finishedProductName, 'max-w-[90px] xl:max-w-[155px]') }),
    batchCol({ key: 'finishedOutputKg', label: 'Output', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.finishedOutputKg).toFixed(0)} KG` }),
    batchCol({ key: 'wastageKg', label: 'Loss', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.wastageKg).toFixed(0)} KG` }),
    batchCol({ key: 'yieldPercent', label: 'Yield', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.yieldPercent}%` }),
    batchCol({
      key: 'status',
      label: 'Status',
      render: (r) => (
        <Badge status={r.status === 'Completed' ? 'Completed' : 'Processing'} className={COMPACT_BADGE}>
          {r.status}
        </Badge>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Milling & Production Batches"
        subtitle="Track raw paddy/pulses issued for milling, finished goods yield, by-products (bran, husk, broken rice), and processing loss"
        badge={<Badge variant="info" icon={LuFactory}>Optional Module</Badge>}
        actions={<Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>New Milling Batch</Button>}
      />

      <DataTable
        columns={columns}
        data={batches}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20]}
        alwaysShowPagination
        itemLabel="batches"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-production"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Milling Production Batch (Optional)" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Batch Date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            <Select label="Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Raw Material Issued" options={products.map((p) => ({ value: p.id, label: p.name }))} value={form.rawProductId} onChange={(e) => setForm({ ...form, rawProductId: e.target.value })} />
            <Input label="Raw Input Weight (KG)" required type="number" value={form.rawInputKg} onChange={(e) => setForm({ ...form, rawInputKg: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select label="Finished Product Produced" options={products.map((p) => ({ value: p.id, label: p.name }))} value={form.finishedProductId} onChange={(e) => setForm({ ...form, finishedProductId: e.target.value })} />
            <Input label="Finished Output Weight (KG)" required type="number" value={form.finishedOutputKg} onChange={(e) => setForm({ ...form, finishedOutputKg: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Bran By-Product (KG)" type="number" value={form.branKg} onChange={(e) => setForm({ ...form, branKg: e.target.value })} />
            <Input label="Husk By-Product (KG)" type="number" value={form.huskKg} onChange={(e) => setForm({ ...form, huskKg: e.target.value })} />
            <Input label="Broken Rice (KG)" type="number" value={form.brokenKg} onChange={(e) => setForm({ ...form, brokenKg: e.target.value })} />
          </div>
          <div className="rounded-lg bg-surface-alt p-3 text-xs flex flex-wrap justify-between gap-2">
            <span>Estimated Milling Loss: <strong>{wastageKg.toFixed(3)} KG</strong></span>
            <span>Finished Yield: <strong>{yieldPercent}%</strong></span>
          </div>
          <Input label="Remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Complete Batch &amp; Update Stock</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
