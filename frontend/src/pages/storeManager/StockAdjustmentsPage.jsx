import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import { LuArrowRightLeft, LuSlidersHorizontal, LuPackage } from 'react-icons/lu';
import { productsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { saveMovementThunk, saveOpeningStockThunk } from '@/store/slices/inventorySlice';
import { TODAY_ISO } from '@/utils/constants';
import { convertToKg, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Card from '@/components/ui/Card';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import WeightInput from '@/components/shared/WeightInput';
import Button from '@/components/ui/Button';
import DataTable from '@/components/shared/DataTable';

export default function StockAdjustmentsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const initialTab = location.pathname.includes('opening')
    ? 'opening'
    : location.pathname.includes('adjustments')
    ? 'adjustments'
    : 'transfers';
  const [tab, setTab] = useState(initialTab);

  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const productsMap = useSelector(productsSelectors.selectEntities);
  const warehousesMap = useSelector(warehousesSelectors.selectEntities);
  const movements = useSelector((state) => state.inventory.stockMovements);
  const openingStock = useSelector((state) => state.inventory.openingStock);
  const bagWeightKg = useSelector((state) => state.admin?.companySettings?.bagWeightKg || 50);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter } = useTableFilters({ pageSize: 8 });

  const [trf, setTrf] = useState({ date: TODAY_ISO, productId: products[0]?.id || '', fromWarehouseId: 'wh-1', toWarehouseId: 'wh-2', quantity: '10', unit: 'Quintal', remarks: '' });
  const [adj, setAdj] = useState({ date: TODAY_ISO, productId: products[0]?.id || '', warehouseId: 'wh-1', direction: 'Decrease', quantity: '1', unit: 'Quintal', reason: '' });
  const [op, setOp] = useState({ date: '2026-04-01', productId: products[0]?.id || '', warehouseId: 'wh-1', quantity: '20', unit: 'Quintal' });
  const [saving, setSaving] = useState(false);

  const handleTabChange = (next) => {
    setTab(next);
    setFilter('page', 1);
    navigate(`/inventory/${next}`, { replace: true });
  };

  const submitTransfer = async (e) => {
    e.preventDefault();
    if (trf.fromWarehouseId === trf.toWarehouseId) {
      dispatch(pushToast({ type: 'error', message: 'Source and destination godowns must be different.' }));
      return;
    }
    setSaving(true);
    try {
      const qtyKg = convertToKg(trf.quantity, trf.unit, bagWeightKg);
      await dispatch(saveMovementThunk({ ...trf, movementType: 'Transfer', qtyKg, reference: `TRF-${Date.now().toString().slice(-4)}`, createdBy: currentUser?.id })).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Stock Transfer', action: 'Created', details: `Transferred ${qtyKg.toFixed(3)} KG of ${productsMap[trf.productId]?.name}` }));
      dispatch(pushToast({ type: 'success', message: 'Godown transfer recorded.' }));
    } finally {
      setSaving(false);
    }
  };

  const submitAdjustment = async (e) => {
    e.preventDefault();
    if (!adj.reason.trim()) {
      dispatch(pushToast({ type: 'error', message: 'Adjustment reason is mandatory.' }));
      return;
    }
    setSaving(true);
    try {
      const qtyKg = convertToKg(adj.quantity, adj.unit, bagWeightKg);
      await dispatch(saveMovementThunk({ ...adj, movementType: 'Adjustment', qtyKg, reference: `ADJ-${Date.now().toString().slice(-4)}`, createdBy: currentUser?.id })).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Stock Adjustment', action: adj.direction, details: `${adj.direction} ${qtyKg.toFixed(3)} KG — ${adj.reason}` }));
      dispatch(pushToast({ type: 'success', message: 'Stock adjustment recorded.' }));
      setAdj({ ...adj, reason: '' });
    } finally {
      setSaving(false);
    }
  };

  const submitOpening = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const qtyKg = convertToKg(op.quantity, op.unit, bagWeightKg);
      await dispatch(saveOpeningStockThunk({ ...op, qtyKg })).unwrap();
      dispatch(pushToast({ type: 'success', message: 'Opening stock balance updated.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="Transfers, Adjustments & Opening Stock" subtitle="Inter-godown shifting, physical audit adjustments with reason, and FY opening stock" />

      <Tabs
        activeTab={tab}
        onChange={handleTabChange}
        className="mb-4"
        tabs={[
          { key: 'transfers', label: 'Stock Transfers', icon: LuArrowRightLeft },
          { key: 'adjustments', label: 'Stock Adjustments', icon: LuSlidersHorizontal },
          { key: 'opening', label: 'Opening Stock', icon: LuPackage },
        ]}
      />

      {tab === 'transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Card title="New Godown Transfer" className="min-w-0">
            <form onSubmit={submitTransfer} className="space-y-3">
              <Input label="Date" type="date" value={trf.date} onChange={(e) => setTrf({ ...trf, date: e.target.value })} />
              <Select label="Variety" options={products.map((p) => ({ value: p.id, label: p.name }))} value={trf.productId} onChange={(e) => setTrf({ ...trf, productId: e.target.value })} />
              <Select label="From Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={trf.fromWarehouseId} onChange={(e) => setTrf({ ...trf, fromWarehouseId: e.target.value })} />
              <Select label="To Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={trf.toWarehouseId} onChange={(e) => setTrf({ ...trf, toWarehouseId: e.target.value })} />
              <WeightInput quantity={trf.quantity} unit={trf.unit} onQuantityChange={(q) => setTrf({ ...trf, quantity: q })} onUnitChange={(u) => setTrf({ ...trf, unit: u })} required />
              <Input label="Remarks" value={trf.remarks} onChange={(e) => setTrf({ ...trf, remarks: e.target.value })} />
              <Button type="submit" className="w-full" loading={saving}>Record Transfer</Button>
            </form>
          </Card>
          <div className="lg:col-span-2 min-w-0">
            <DataTable
              data={movements.filter((m) => m.movementType === 'Transfer')}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              pageSizeOptions={[8, 12, 20]}
              alwaysShowPagination
              itemLabel="transfers"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
                alignCol({ key: 'productId', label: 'Variety', render: (r) => renderTruncated(productsMap[r.productId]?.name, 'max-w-[90px] xl:max-w-[155px]') }),
                alignCol({ key: 'fromWarehouseId', label: 'From', cellClassName: 'font-medium', render: (r) => warehousesMap[r.fromWarehouseId]?.code }),
                alignCol({ key: 'toWarehouseId', label: 'To', cellClassName: 'font-medium', render: (r) => warehousesMap[r.toWarehouseId]?.code }),
                alignCol({ key: 'qtyKg', label: 'Weight', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.qtyKg).toFixed(1)} KG` }),
                alignCol({ key: 'remarks', label: 'Remarks', render: (r) => renderTruncated(r.remarks, 'max-w-[100px] xl:max-w-[200px]') }),
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Card title="New Physical Stock Adjustment" className="min-w-0">
            <form onSubmit={submitAdjustment} className="space-y-3">
              <Input label="Date" type="date" value={adj.date} onChange={(e) => setAdj({ ...adj, date: e.target.value })} />
              <Select label="Variety" options={products.map((p) => ({ value: p.id, label: p.name }))} value={adj.productId} onChange={(e) => setAdj({ ...adj, productId: e.target.value })} />
              <Select label="Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={adj.warehouseId} onChange={(e) => setAdj({ ...adj, warehouseId: e.target.value })} />
              <Select label="Adjustment Direction" options={['Decrease', 'Increase']} value={adj.direction} onChange={(e) => setAdj({ ...adj, direction: e.target.value })} />
              <WeightInput quantity={adj.quantity} unit={adj.unit} onQuantityChange={(q) => setAdj({ ...adj, quantity: q })} onUnitChange={(u) => setAdj({ ...adj, unit: u })} required />
              <Input label="Mandatory Reason" required value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="Moisture shrinkage / audit variance..." />
              <Button type="submit" className="w-full" loading={saving}>Post Adjustment</Button>
            </form>
          </Card>
          <div className="lg:col-span-2 min-w-0">
            <DataTable
              data={movements.filter((m) => m.movementType === 'Adjustment')}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              pageSizeOptions={[8, 12, 20]}
              alwaysShowPagination
              itemLabel="adjustments"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
                alignCol({ key: 'productId', label: 'Variety', render: (r) => renderTruncated(productsMap[r.productId]?.name, 'max-w-[100px] xl:max-w-[165px]') }),
                alignCol({ key: 'direction', label: 'Direction' }),
                alignCol({ key: 'qtyKg', label: 'Weight', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.qtyKg).toFixed(1)} KG` }),
                alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[115px] xl:max-w-[210px]') }),
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'opening' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Card title="Set Opening Stock (01-04-2026)" className="min-w-0">
            <form onSubmit={submitOpening} className="space-y-3">
              <Select label="Variety" options={products.map((p) => ({ value: p.id, label: p.name }))} value={op.productId} onChange={(e) => setOp({ ...op, productId: e.target.value })} />
              <Select label="Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={op.warehouseId} onChange={(e) => setOp({ ...op, warehouseId: e.target.value })} />
              <WeightInput quantity={op.quantity} unit={op.unit} onQuantityChange={(q) => setOp({ ...op, quantity: q })} onUnitChange={(u) => setOp({ ...op, unit: u })} required />
              <Button type="submit" className="w-full" loading={saving}>Update Opening Stock</Button>
            </form>
          </Card>
          <div className="lg:col-span-2 min-w-0">
            <DataTable
              data={openingStock}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              pageSizeOptions={[8, 12, 20]}
              alwaysShowPagination
              itemLabel="entries"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'productId', label: 'Variety', render: (r) => renderTruncated(productsMap[r.productId]?.name || r.productId, 'max-w-[140px] xl:max-w-[220px]') }),
                alignCol({ key: 'warehouseId', label: 'Godown', render: (r) => renderTruncated(warehousesMap[r.warehouseId]?.name || r.warehouseId, 'max-w-[140px] xl:max-w-[220px]') }),
                alignCol({ key: 'qtyKg', label: 'Opening Weight (KG)', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.qtyKg).toFixed(1)} KG` }),
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
