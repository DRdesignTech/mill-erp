import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuFactory } from 'react-icons/lu';
import { productsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { fetchProductsThunk, fetchWarehousesThunk } from '@/store/thunks/masterThunks';
import { fetchStockByWarehouseThunk } from '@/store/thunks/inventoryThunks';
import { fetchProductionBatchesThunk, saveProductionBatchThunk } from '@/store/slices/inventorySlice';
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
  const byWarehouse = useSelector((state) => state.inventory.byWarehouse || []);
  const loading = useSelector((state) => state.inventory.loading);
  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter } = useTableFilters({ pageSize: 8 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    date: TODAY_ISO,
    warehouseId: '',
    finishedWarehouseId: '',
    rawProductId: '',
    rawInputKg: '',
    finishedProductId: '',
    finishedOutputKg: '',
    branKg: '',
    huskKg: '',
    brokenKg: '',
    remarks: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dispatch(fetchProductionBatchesThunk({ pageSize: 100 }));
    if (warehouses.length === 0) dispatch(fetchWarehousesThunk({ pageSize: 100 }));
    if (products.length === 0) dispatch(fetchProductsThunk({ pageSize: 200 }));
  }, [dispatch, warehouses.length, products.length]);

  const effectiveWarehouseId = form.warehouseId || warehouses[0]?.id || '';
  const effectiveTargetWarehouseId = form.finishedWarehouseId || effectiveWarehouseId;

  // Load live stock whenever From Godown changes or modal opens
  useEffect(() => {
    if (!effectiveWarehouseId) return;
    dispatch(
      fetchStockByWarehouseThunk({
        warehouseId: effectiveWarehouseId,
        nonZeroOnly: 'true',
        pageSize: 100,
      })
    );
  }, [dispatch, effectiveWarehouseId, open]);

  // Merge duplicate rows of the same product inside the selected From Godown
  const mergedRawStock = useMemo(() => {
    const map = new Map();
    for (const row of byWarehouse) {
      if (row.warehouseId !== effectiveWarehouseId) continue;
      const qtyKg = Number(row.quantityKg ?? 0);
      if (!Number.isFinite(qtyKg) || qtyKg <= 0) continue;
      const pid = row.productId || row.product?.id;
      if (!pid) continue;
      const prodMeta = products.find((p) => p.id === pid);
      const name = row.product?.name || prodMeta?.name || 'Unnamed Product';
      const existing = map.get(pid) || { productId: pid, name, totalKg: 0 };
      existing.totalKg += qtyKg;
      map.set(pid, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [byWarehouse, effectiveWarehouseId, products]);

  const selectedRawStock = useMemo(
    () => mergedRawStock.find((p) => p.productId === form.rawProductId) || null,
    [mergedRawStock, form.rawProductId]
  );

  const effectiveRawProductId = selectedRawStock ? selectedRawStock.productId : '';
  const effectiveFinishedProductId = form.finishedProductId || '';

  const rawIn = Number(form.rawInputKg) || 0;
  const finOut = Number(form.finishedOutputKg) || 0;
  const bpTotal =
    (Number(form.branKg) || 0) + (Number(form.huskKg) || 0) + (Number(form.brokenKg) || 0);
  const wastageKg = Math.max(0, rawIn - finOut - bpTotal);
  const yieldPercent = rawIn > 0 ? Math.round((finOut / rawIn) * 1000) / 10 : 0;

  const findProductByName = (keyword) =>
    products.find((p) => (p.name || '').toLowerCase().includes(keyword))?.id || null;

  const handleOpen = () => {
    const defaultFromWh = form.warehouseId || warehouses[0]?.id || '';
    setForm((prev) => ({
      ...prev,
      warehouseId: defaultFromWh,
    }));
    setOpen(true);
  };

  const handleFromWarehouseChange = (nextWh) => {
    setForm((prev) => ({
      ...prev,
      warehouseId: nextWh,
      rawProductId: '',
      rawInputKg: '',
    }));
  };

  const handleRawProductChange = (nextProductId) => {
    const matched = mergedRawStock.find((p) => p.productId === nextProductId);
    setForm((prev) => ({
      ...prev,
      rawProductId: nextProductId,
      rawInputKg: matched ? Number(matched.totalKg.toFixed(3)).toString() : '',
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (rawIn <= 0 || finOut <= 0) {
      dispatch(pushToast({ type: 'error', message: 'Enter valid raw input and finished output weights.' }));
      return;
    }
    if (!effectiveWarehouseId || !effectiveRawProductId || !effectiveFinishedProductId) {
      dispatch(
        pushToast({
          type: 'error',
          message: 'Please select a godown, raw material, and finished product.',
        })
      );
      return;
    }
    if (selectedRawStock && rawIn > selectedRawStock.totalKg + 0.001) {
      dispatch(
        pushToast({
          type: 'error',
          message: `Raw input weight (${rawIn} KG) exceeds available stock (${selectedRawStock.totalKg.toFixed(3)} KG) in selected godown.`,
        })
      );
      return;
    }
    if (finOut + bpTotal > rawIn + 0.001) {
      dispatch(
        pushToast({
          type: 'error',
          message: 'Finished output plus by-products cannot exceed raw input weight.',
        })
      );
      return;
    }

    setSaving(true);
    try {
      const byProducts = [
        { productId: findProductByName('bran'), name: 'Rice Bran (Konda)', qtyKg: Number(form.branKg) || 0 },
        { productId: findProductByName('husk'), name: 'Paddy Husk (Bhusa)', qtyKg: Number(form.huskKg) || 0 },
        { productId: findProductByName('broken'), name: 'Broken Rice (Kanki)', qtyKg: Number(form.brokenKg) || 0 },
      ].filter((bp) => bp.qtyKg > 0);

      const saved = await dispatch(
        saveProductionBatchThunk({
          batchDate: form.date,
          warehouseId: effectiveWarehouseId,
          finishedWarehouseId: effectiveTargetWarehouseId,
          rawProductId: effectiveRawProductId,
          rawInputKg: rawIn,
          finishedProductId: effectiveFinishedProductId,
          finishedOutputKg: finOut,
          byProducts,
          remarks: form.remarks || null,
        })
      ).unwrap();

      // Refresh live stock in source godown so raw material balance reflects the deduction immediately
      dispatch(
        fetchStockByWarehouseThunk({
          warehouseId: effectiveWarehouseId,
          nonZeroOnly: 'true',
          pageSize: 100,
        })
      );

      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Production',
          action: 'Completed',
          details: `Completed milling batch ${saved.batchNumber} (${saved.yieldPercent ?? yieldPercent}% yield)`,
        })
      );
      dispatch(
        pushToast({
          type: 'success',
          message: `Batch ${saved.batchNumber} recorded; raw stock reduced and finished stock updated.`,
        })
      );
      setForm((prev) => ({
        ...prev,
        rawProductId: '',
        rawInputKg: '',
        finishedProductId: '',
        finishedOutputKg: '',
        branKg: '',
        huskKg: '',
        brokenKg: '',
        remarks: '',
      }));
      setOpen(false);
    } catch (err) {
      dispatch(
        pushToast({
          type: 'error',
          message: err?.message || 'Failed to record milling batch.',
        })
      );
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
    batchCol({
      key: 'batchNumber',
      label: 'Batch #',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{r.batchNumber}</span>,
    }),
    batchCol({
      key: 'date',
      label: 'Date',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.batchDate || r.date),
    }),
    batchCol({
      key: 'rawProductName',
      label: 'Raw Material',
      render: (r) => renderTruncated(r.rawProductName || '—', 'max-w-[85px] xl:max-w-[145px]'),
    }),
    batchCol({
      key: 'rawInputKg',
      label: 'Input',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.rawInputKg).toFixed(0)} KG`,
    }),
    batchCol({
      key: 'finishedProductName',
      label: 'Finished',
      render: (r) => renderTruncated(r.finishedProductName || '—', 'max-w-[90px] xl:max-w-[155px]'),
    }),
    batchCol({
      key: 'finishedOutputKg',
      label: 'Output',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.finishedOutputKg).toFixed(0)} KG`,
    }),
    batchCol({
      key: 'wastageKg',
      label: 'Loss',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.wastageKg).toFixed(0)} KG`,
    }),
    batchCol({
      key: 'yieldPercent',
      label: 'Yield',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.yieldPercent).toFixed(1)}%`,
    }),
    batchCol({
      key: 'status',
      label: 'Status',
      render: (r) => {
        const isDone = String(r.status || '').toUpperCase() === 'COMPLETED';
        const label = isDone ? 'Completed' : r.status || 'Processing';
        return (
          <Badge status={isDone ? 'Completed' : 'Processing'} className={COMPACT_BADGE}>
            {label}
          </Badge>
        );
      },
    }),
  ];

  const fromGodownName = warehouses.find((w) => w.id === effectiveWarehouseId)?.name || 'Selected Godown';

  return (
    <div>
      <PageHeader
        title="Milling & Production Batches"
        subtitle="Track raw paddy/pulses issued for milling, finished goods yield, by-products, and processing loss"
        badge={<Badge variant="info" icon={LuFactory}>Live Stock Ledger</Badge>}
        actions={<Button size="sm" icon={LuPlus} onClick={handleOpen}>New Milling Batch</Button>}
      />

      <DataTable
        columns={columns}
        data={batches}
        loading={loading}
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

      <Modal open={open} onClose={() => setOpen(false)} title="Record Milling Production Batch" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Batch Date"
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
            <Select
              label="From Godown (Raw Material)"
              required
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              value={effectiveWarehouseId}
              onChange={(e) => handleFromWarehouseChange(e.target.value)}
            />
            <Select
              label="To Godown (Finished Item)"
              options={[
                { value: '', label: `Same as From (${fromGodownName})` },
                ...warehouses
                  .filter((w) => w.id !== effectiveWarehouseId)
                  .map((w) => ({ value: w.id, label: w.name })),
              ]}
              value={form.finishedWarehouseId}
              onChange={(e) => setForm({ ...form, finishedWarehouseId: e.target.value })}
              helperText="Optional — defaults to From Godown"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <Select
              label="Raw Material Issued"
              required
              placeholder={
                mergedRawStock.length === 0
                  ? 'No stock in selected godown'
                  : 'Select raw material'
              }
              options={mergedRawStock.map((p) => ({
                value: p.productId,
                label: `${p.name} — ${p.totalKg.toFixed(3)} KG (${(p.totalKg / 100).toFixed(2)} Qtl)`,
              }))}
              value={effectiveRawProductId}
              onChange={(e) => handleRawProductChange(e.target.value)}
              helperText={
                mergedRawStock.length === 0
                  ? 'This godown currently has no stocked raw material.'
                  : selectedRawStock
                    ? `Available (merged): ${selectedRawStock.totalKg.toFixed(3)} KG (${(selectedRawStock.totalKg / 100).toFixed(2)} Qtl)`
                    : 'Products are filtered by selected From Godown.'
              }
            />
            <Input
              label="Raw Input Weight (KG)"
              required
              type="number"
              placeholder="Auto-filled on product selection"
              value={form.rawInputKg}
              onChange={(e) => setForm({ ...form, rawInputKg: e.target.value })}
              helperText={
                selectedRawStock && rawIn > 0
                  ? `Remaining after batch: ${Math.max(0, selectedRawStock.totalKg - rawIn).toFixed(3)} KG`
                  : undefined
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
            <Select
              label="Finished Product Produced"
              required
              placeholder="Select finished product"
              options={products.map((p) => ({ value: p.id, label: p.name }))}
              value={effectiveFinishedProductId}
              onChange={(e) => setForm({ ...form, finishedProductId: e.target.value })}
            />
            <Input
              label="Finished Output Weight (KG)"
              required
              type="number"
              placeholder="Enter finished weight (KG)"
              value={form.finishedOutputKg}
              onChange={(e) => setForm({ ...form, finishedOutputKg: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Bran By-Product (KG)"
              type="number"
              placeholder="Optional"
              value={form.branKg}
              onChange={(e) => setForm({ ...form, branKg: e.target.value })}
            />
            <Input
              label="Husk By-Product (KG)"
              type="number"
              placeholder="Optional"
              value={form.huskKg}
              onChange={(e) => setForm({ ...form, huskKg: e.target.value })}
            />
            <Input
              label="Broken Product (KG)"
              type="number"
              placeholder="Optional"
              value={form.brokenKg}
              onChange={(e) => setForm({ ...form, brokenKg: e.target.value })}
            />
          </div>

          <div className="rounded-lg bg-surface-alt p-3 text-xs flex flex-wrap justify-between gap-2">
            <span>By-Products: <strong>{bpTotal.toFixed(1)} KG</strong></span>
            <span>Wastage / Loss: <strong className="text-danger">{wastageKg.toFixed(1)} KG</strong></span>
            <span>Yield: <strong className="text-accent">{yieldPercent.toFixed(1)}%</strong></span>
          </div>

          <Input
            label="Remarks"
            placeholder="Optional milling notes..."
            value={form.remarks}
            onChange={(e) => setForm({ ...form, remarks: e.target.value })}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Batch</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
