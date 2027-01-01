import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import {
  LuArrowRightLeft,
  LuSlidersHorizontal,
  LuPackage,
  LuSend,
  LuCircleCheck,
  LuRotateCcw,
  LuArrowRight,
} from 'react-icons/lu';
import {
  productsSelectors,
  warehousesSelectors,
  fetchProductsThunk,
  fetchWarehousesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchStockDocumentsThunk,
  fetchStockByWarehouseThunk,
  createTransferThunk,
  createAdjustmentThunk,
  createOpeningStockThunk,
  submitAdjustmentThunk,
  approveAdjustmentThunk,
  reverseStockDocumentThunk,
} from '@/store/thunks/inventoryThunks';
import { TODAY_ISO } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Card from '@/components/ui/Card';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import WeightInput from '@/components/shared/WeightInput';
import Button from '@/components/ui/Button';
import DataTable from '@/components/shared/DataTable';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const UNIT_TO_API = { KG: 'KG', Quintal: 'QUINTAL', Ton: 'TON', Bags: 'BAG', Bag: 'BAG' };
const fmt2 = (val) => Number(val || 0).toFixed(2);

export default function StockAdjustmentsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can } = usePermission();

  const initialTab = location.pathname.includes('opening')
    ? 'opening'
    : location.pathname.includes('adjustments')
    ? 'adjustments'
    : 'transfers';
  const [tab, setTab] = useState(initialTab);

  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const documents = useSelector((state) => state.inventory.documents);
  const byWarehouse = useSelector((state) => state.inventory.byWarehouse);
  const saving = useSelector((state) => state.inventory.saving);
  const { filters, setFilter } = useTableFilters({ pageSize: 10 });

  const defaultProductId = products[0]?.id || '';
  const defaultWarehouseId = warehouses[0]?.id || '';
  const defaultWarehouse2Id = warehouses[1]?.id || defaultWarehouseId;

  const [trf, setTrf] = useState({ documentDate: TODAY_ISO, productId: '', fromWarehouseId: '', toWarehouseId: '', quantity: '10', unit: 'Quintal', reason: '' });
  const [adj, setAdj] = useState({ documentDate: TODAY_ISO, productId: '', warehouseId: '', direction: 'OUT', quantity: '1', unit: 'Quintal', reason: '' });
  const [op, setOp] = useState({ documentDate: '2026-04-01', productId: '', warehouseId: '', quantity: '20', unit: 'Quintal', reason: 'Initial FY Opening Stock' });
  const [reverseDoc, setReverseDoc] = useState(null);
  const [formAction, setFormAction] = useState(null); // 'transfer' | 'adj-draft' | 'adj-submit' | 'opening'
  const [rowBusyId, setRowBusyId] = useState(null);

  const effTrf = {
    ...trf,
    productId: trf.productId || defaultProductId,
    fromWarehouseId: trf.fromWarehouseId || defaultWarehouseId,
    toWarehouseId: trf.toWarehouseId || defaultWarehouse2Id,
  };
  const effAdj = {
    ...adj,
    productId: adj.productId || defaultProductId,
    warehouseId: adj.warehouseId || defaultWarehouseId,
  };
  const effOp = {
    ...op,
    productId: op.productId || defaultProductId,
    warehouseId: op.warehouseId || defaultWarehouseId,
  };

  const loadDocuments = () => {
    dispatch(fetchStockDocumentsThunk({ pageSize: 100 }));
    dispatch(fetchStockByWarehouseThunk({ pageSize: 100 }));
  };

  useEffect(() => {
    dispatch(fetchProductsThunk({ pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const handleTabChange = (next) => {
    setTab(next);
    setFilter('page', 1);
    navigate(`/inventory/${next}`, { replace: true });
  };

  const submitTransfer = async (e) => {
    e.preventDefault();
    if (effTrf.fromWarehouseId === effTrf.toWarehouseId) {
      dispatch(pushToast({ type: 'error', message: 'Source and destination godowns must be different.' }));
      return;
    }
    setFormAction('transfer');
    try {
      await dispatch(
        createTransferThunk({
          documentDate: effTrf.documentDate,
          fromWarehouseId: effTrf.fromWarehouseId,
          toWarehouseId: effTrf.toWarehouseId,
          reason: effTrf.reason?.trim() || 'Inter-godown transfer',
          lines: [{ productId: effTrf.productId, quantity: effTrf.quantity, unit: UNIT_TO_API[effTrf.unit] || 'QUINTAL' }],
        })
      ).unwrap();
      setTrf((prev) => ({ ...prev, reason: '' }));
      loadDocuments();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Transfer failed.' }));
    } finally {
      setFormAction(null);
    }
  };

  const handleAdjustmentSave = async (submitAfter) => {
    if (!effAdj.reason.trim() || effAdj.reason.trim().length < 3) {
      dispatch(pushToast({ type: 'error', message: 'Adjustment reason (min 3 chars) is mandatory.' }));
      return;
    }
    setFormAction(submitAfter ? 'adj-submit' : 'adj-draft');
    try {
      await dispatch(
        createAdjustmentThunk({
          documentDate: effAdj.documentDate,
          warehouseId: effAdj.warehouseId,
          direction: effAdj.direction,
          reason: effAdj.reason.trim(),
          submit: submitAfter,
          lines: [{ productId: effAdj.productId, quantity: effAdj.quantity, unit: UNIT_TO_API[effAdj.unit] || 'QUINTAL' }],
        })
      ).unwrap();
      setAdj((prev) => ({ ...prev, reason: '' }));
      loadDocuments();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Adjustment failed.' }));
    } finally {
      setFormAction(null);
    }
  };

  const submitOpening = async (e) => {
    e.preventDefault();
    setFormAction('opening');
    try {
      await dispatch(
        createOpeningStockThunk({
          documentDate: effOp.documentDate,
          warehouseId: effOp.warehouseId,
          reason: effOp.reason?.trim() || 'Opening stock balance',
          lines: [{ productId: effOp.productId, quantity: effOp.quantity, unit: UNIT_TO_API[effOp.unit] || 'QUINTAL' }],
        })
      ).unwrap();
      loadDocuments();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Opening stock failed.' }));
    } finally {
      setFormAction(null);
    }
  };

  const transfersList = documents.filter((d) => d.type === 'TRANSFER');
  const adjustmentsList = documents.filter((d) => d.type === 'ADJUSTMENT');
  const openingList = documents.filter((d) => d.type === 'OPENING_STOCK');

  const transfersTotalKg = transfersList.reduce((sum, d) => sum + Number(d.totalWeightKg || 0), 0);
  const pendingAdjCount = adjustmentsList.filter((d) => d.status === 'PENDING_APPROVAL').length;
  const openingTotalKg = openingList.reduce((sum, d) => sum + Number(d.totalWeightKg || 0), 0);
  const fromWhObj = warehouses.find((w) => w.id === effTrf.fromWarehouseId);
  const toWhObj = warehouses.find((w) => w.id === effTrf.toWarehouseId);

  return (
    <div>
      <PageHeader title="Transfers, Adjustments & Opening Stock" subtitle="Inter-godown shifting, approval-routed adjustments, and opening balances" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted">Godown Transfers</p>
            <p className="text-lg font-extrabold text-main tabular-nums-slashed mt-0.5">{transfersList.length}</p>
            <p className="text-[11px] text-muted tabular-nums-slashed">{transfersTotalKg.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG moved</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-info/10 text-info border border-info/20">
            <LuArrowRightLeft className="h-5 w-5" />
          </span>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted">Stock Adjustments</p>
            <p className="text-lg font-extrabold text-main tabular-nums-slashed mt-0.5">{adjustmentsList.length}</p>
            <p className={`text-[11px] ${pendingAdjCount > 0 ? 'text-warning font-semibold' : 'text-muted'}`}>
              {pendingAdjCount} pending approval
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning/10 text-warning border border-warning/20">
            <LuSlidersHorizontal className="h-5 w-5" />
          </span>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted">Opening Entries</p>
            <p className="text-lg font-extrabold text-main tabular-nums-slashed mt-0.5">{openingList.length}</p>
            <p className="text-[11px] text-muted tabular-nums-slashed">{openingTotalKg.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG posted</p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-success/10 text-success border border-success/20">
            <LuPackage className="h-5 w-5" />
          </span>
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={handleTabChange}
        className="mb-4"
        tabs={[
          { key: 'transfers', label: 'Stock Transfers', icon: LuArrowRightLeft, count: transfersList.length },
          { key: 'adjustments', label: 'Stock Adjustments', icon: LuSlidersHorizontal, count: adjustmentsList.length },
          { key: 'opening', label: 'Opening Stock', icon: LuPackage, count: openingList.length },
        ]}
      />

      {tab === 'transfers' && (
        <div className="space-y-4">
          <Card
            title="New Godown Transfer"
            subtitle="Move stocked varieties between godowns"
            className="min-w-0"
            action={
              fromWhObj && toWhObj ? (
                <div
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    effTrf.fromWarehouseId === effTrf.toWarehouseId
                      ? 'border-danger/40 bg-danger/10 text-danger'
                      : 'border-border bg-surface-alt/60 text-main'
                  }`}
                >
                  <span>{fromWhObj.code || fromWhObj.name}</span>
                  <LuArrowRight className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>{toWhObj.code || toWhObj.name}</span>
                </div>
              ) : null
            }
          >
            <form onSubmit={submitTransfer} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-2">
                  <Input
                    label="Date"
                    type="date"
                    required
                    value={effTrf.documentDate}
                    onChange={(e) => setTrf({ ...effTrf, documentDate: e.target.value })}
                  />
                </div>
                <div className="md:col-span-3">
                  <Select
                    label="From Godown"
                    required
                    options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    value={effTrf.fromWarehouseId}
                    onChange={(e) => {
                      const nextWh = e.target.value;
                      const firstStocked = products.find((p) =>
                        byWarehouse.some((b) => b.warehouseId === nextWh && b.productId === p.id && Number(b.quantityKg || 0) > 0)
                      );
                      setTrf({ ...effTrf, fromWarehouseId: nextWh, productId: firstStocked?.id || '' });
                    }}
                  />
                </div>
                <div className="md:col-span-4">
                  {(() => {
                    const stockedProducts = products.filter((p) =>
                      byWarehouse.some((b) => b.warehouseId === effTrf.fromWarehouseId && b.productId === p.id && Number(b.quantityKg || 0) > 0)
                    );
                    const selectedStockRow = byWarehouse.find(
                      (b) => b.warehouseId === effTrf.fromWarehouseId && b.productId === effTrf.productId
                    );
                    const selectedQtyKg = selectedStockRow ? Number(selectedStockRow.quantityKg || 0) : 0;
                    return (
                      <Select
                        label="Variety"
                        required
                        placeholder={stockedProducts.length === 0 ? 'No stock in selected godown' : 'Select variety'}
                        options={stockedProducts.map((p) => {
                          const row = byWarehouse.find((b) => b.warehouseId === effTrf.fromWarehouseId && b.productId === p.id);
                          const qtyKg = row ? Number(row.quantityKg || 0) : 0;
                          return {
                            value: p.id,
                            label: `${p.name} — ${fmt2(qtyKg)} KG (${fmt2(qtyKg / 100)} Qtl)`,
                          };
                        })}
                        value={stockedProducts.some((p) => p.id === effTrf.productId) ? effTrf.productId : ''}
                        onChange={(e) => setTrf({ ...effTrf, productId: e.target.value })}
                        helperText={
                          stockedProducts.length === 0
                            ? 'This godown currently has no available stock.'
                            : effTrf.productId && selectedQtyKg > 0
                            ? `Available: ${fmt2(selectedQtyKg)} KG (${fmt2(selectedQtyKg / 100)} Qtl)`
                            : undefined
                        }
                      />
                    );
                  })()}
                </div>
                <div className="md:col-span-3">
                  <Select
                    label="To Godown"
                    required
                    options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    value={effTrf.toWarehouseId}
                    onChange={(e) => setTrf({ ...effTrf, toWarehouseId: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-4">
                  <WeightInput
                    quantity={effTrf.quantity}
                    unit={effTrf.unit}
                    onQuantityChange={(q) => setTrf({ ...effTrf, quantity: q })}
                    onUnitChange={(u) => setTrf({ ...effTrf, unit: u })}
                    required
                  />
                </div>
                <div className="md:col-span-8">
                  <Input
                    label="Reason / Notes"
                    value={effTrf.reason}
                    onChange={(e) => setTrf({ ...effTrf, reason: e.target.value })}
                    placeholder="Transfer reason..."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="text-xs text-muted">
                  {fromWhObj && toWhObj && effTrf.fromWarehouseId === effTrf.toWarehouseId ? (
                    <span className="font-medium text-danger">Please select two different godowns to transfer stock.</span>
                  ) : fromWhObj && toWhObj ? (
                    <span>
                      Transferring from <strong className="text-main">{fromWhObj.name}</strong> to{' '}
                      <strong className="text-main">{toWhObj.name}</strong>
                    </span>
                  ) : null}
                </div>
                <Button type="submit" className="min-w-[160px]" icon={LuArrowRightLeft} loading={formAction === 'transfer'}>
                  Post Transfer
                </Button>
              </div>
            </form>
          </Card>
          <div className="min-w-0">
            <DataTable
              data={transfersList}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              alwaysShowPagination
              itemLabel="transfers"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'documentNumber', label: 'Ref #', cellClassName: 'whitespace-nowrap', render: (r) => <span className="font-bold tabular-nums-slashed">{r.documentNumber}</span> }),
                alignCol({ key: 'documentDate', label: 'Date', cellClassName: 'whitespace-nowrap tabular-nums-slashed text-muted', render: (r) => formatDate(r.documentDate) }),
                alignCol({
                  key: 'route',
                  label: 'Route',
                  cellClassName: 'whitespace-nowrap',
                  render: (r) => (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-alt/70 px-2 py-0.5 text-[11px] font-semibold text-main">
                      <span>{r.fromWarehouse?.code || '—'}</span>
                      <LuArrowRight className="h-3 w-3 text-accent" />
                      <span>{r.toWarehouse?.code || '—'}</span>
                    </span>
                  ),
                }),
                alignCol({ key: 'totalWeightKg', label: 'Weight', align: 'right', cellClassName: 'whitespace-nowrap tabular-nums-slashed font-semibold', render: (r) => `${fmt2(r.totalWeightKg)} KG` }),
                alignCol({ key: 'reason', label: 'Notes', render: (r) => renderTruncated(r.reason || '—', 'max-w-[140px] xl:max-w-[200px]') }),
                alignCol({ key: 'status', label: 'Status', cellClassName: 'whitespace-nowrap', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
                alignCol({
                  key: 'actions',
                  label: 'Action',
                  align: 'right',
                  cellClassName: 'whitespace-nowrap',
                  render: (r) =>
                    r.status === 'POSTED' && can('inventory.document.reverse') ? (
                      <Button size="xs" variant="danger" icon={LuRotateCcw} onClick={() => setReverseDoc(r)}>Reverse</Button>
                    ) : null,
                }),
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Card title="New Physical Stock Adjustment" subtitle="Up to 100 KG: Purchase Manager (PM) • Above 100 KG: PM + Owner" className="min-w-0">
            <div className="space-y-3">
              <Input label="Date" type="date" required value={effAdj.documentDate} onChange={(e) => setAdj({ ...effAdj, documentDate: e.target.value })} />
              <Select label="Variety" required options={products.map((p) => ({ value: p.id, label: p.name }))} value={effAdj.productId} onChange={(e) => setAdj({ ...effAdj, productId: e.target.value })} />
              <Select label="Godown" required options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={effAdj.warehouseId} onChange={(e) => setAdj({ ...effAdj, warehouseId: e.target.value })} />
              <Select
                label="Direction"
                options={[
                  { value: 'OUT', label: 'Decrease (OUT)' },
                  { value: 'IN', label: 'Increase (IN)' },
                ]}
                value={effAdj.direction}
                onChange={(e) => setAdj({ ...effAdj, direction: e.target.value })}
              />
              <WeightInput quantity={effAdj.quantity} unit={effAdj.unit} onQuantityChange={(q) => setAdj({ ...effAdj, quantity: q })} onUnitChange={(u) => setAdj({ ...effAdj, unit: u })} required />
              <Input label="Mandatory Reason" required value={effAdj.reason} onChange={(e) => setAdj({ ...effAdj, reason: e.target.value })} placeholder="Moisture shrinkage / physical audit variance..." />
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" loading={formAction === 'adj-draft'} onClick={() => handleAdjustmentSave(false)}>Save Draft</Button>
                <Button type="button" className="flex-1" icon={LuSend} loading={formAction === 'adj-submit'} onClick={() => handleAdjustmentSave(true)}>Submit</Button>
              </div>
            </div>
          </Card>
          <div className="lg:col-span-2 min-w-0">
            <DataTable
              data={adjustmentsList}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              alwaysShowPagination
              itemLabel="adjustments"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'documentNumber', label: 'Ref #', render: (r) => <span className="font-bold">{r.documentNumber || 'Draft'}</span> }),
                alignCol({ key: 'documentDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate) }),
                alignCol({ key: 'direction', label: 'Dir', render: (r) => <Badge variant={r.direction === 'IN' ? 'success' : 'warning'} className={COMPACT_BADGE}>{r.direction}</Badge> }),
                alignCol({ key: 'totalWeightKg', label: 'Weight', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${fmt2(r.totalWeightKg)} KG` }),
                alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
                alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[115px] xl:max-w-[190px]') }),
                alignCol({
                  key: 'actions',
                  label: 'Action',
                  align: 'right',
                  render: (r) => (
                    <div className="inline-flex gap-1">
                      {(r.status === 'DRAFT' || r.status === 'RETURNED') && (
                        <Button
                          size="xs"
                          icon={LuSend}
                          loading={rowBusyId === r.id}
                          onClick={async () => {
                            setRowBusyId(r.id);
                            try {
                              await dispatch(submitAdjustmentThunk({ id: r.id })).unwrap();
                              loadDocuments();
                            } catch (err) {
                              dispatch(pushToast({ type: 'error', message: err?.message || 'Submit failed.' }));
                            } finally {
                              setRowBusyId(null);
                            }
                          }}
                        >
                          Submit
                        </Button>
                      )}
                      {r.status === 'PENDING_APPROVAL' && can('inventory.adjustment.approve') && (
                        <Button
                          size="xs"
                          icon={LuCircleCheck}
                          loading={rowBusyId === r.id}
                          onClick={async () => {
                            setRowBusyId(r.id);
                            try {
                              await dispatch(approveAdjustmentThunk({ id: r.id })).unwrap();
                              loadDocuments();
                            } catch (err) {
                              const rawMsg = err?.message || 'Approval failed.';
                              const isSmall = Number(r.totalWeightKg || 0) <= 100;
                              const ruleHint = isSmall
                                ? 'For adjustments up to 100 KG, Purchase Manager (PM) approval is required.'
                                : 'For adjustments above 100 KG, both Purchase Manager (PM) and Owner approvals are required.';
                              const friendlyMsg = rawMsg.toLowerCase().includes('maker-checker')
                                ? `You cannot approve your own submitted entry. ${ruleHint}`
                                : `${rawMsg} — ${ruleHint}`;
                              dispatch(pushToast({ type: 'error', title: 'Approval Required', message: friendlyMsg }));
                            } finally {
                              setRowBusyId(null);
                            }
                          }}
                        >
                          Approve
                        </Button>
                      )}
                      {r.status === 'POSTED' && can('inventory.document.reverse') && (
                        <Button size="xs" variant="danger" icon={LuRotateCcw} onClick={() => setReverseDoc(r)}>
                          Reverse
                        </Button>
                      )}
                    </div>
                  ),
                }),
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'opening' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Card title="Post Opening Stock Balance" className="min-w-0">
            <form onSubmit={submitOpening} className="space-y-3">
              <Input label="As-of Date" type="date" required value={effOp.documentDate} onChange={(e) => setOp({ ...effOp, documentDate: e.target.value })} />
              <Select label="Godown" required options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={effOp.warehouseId} onChange={(e) => setOp({ ...effOp, warehouseId: e.target.value })} />
              <Select
                label="Variety"
                required
                options={products.map((p) => {
                  const row = byWarehouse.find((b) => b.warehouseId === effOp.warehouseId && b.productId === p.id);
                  const qtyKg = row ? Number(row.quantityKg || 0) : 0;
                  return {
                    value: p.id,
                    label: `${p.name} — ${fmt2(qtyKg)} KG (${fmt2(qtyKg / 100)} Qtl)`,
                  };
                })}
                value={effOp.productId}
                onChange={(e) => setOp({ ...effOp, productId: e.target.value })}
              />
              <WeightInput quantity={effOp.quantity} unit={effOp.unit} onQuantityChange={(q) => setOp({ ...effOp, quantity: q })} onUnitChange={(u) => setOp({ ...effOp, unit: u })} required />
              <Button type="submit" className="w-full" loading={formAction === 'opening'}>Post Opening Stock</Button>
            </form>
          </Card>
          <div className="lg:col-span-2 min-w-0">
            <DataTable
              data={openingList}
              page={filters.page}
              pageSize={filters.pageSize}
              onPageChange={(p) => setFilter('page', p)}
              onPageSizeChange={(size) => setFilter('pageSize', size)}
              alwaysShowPagination
              itemLabel="entries"
              scrollClassName="overflow-x-auto"
              columns={[
                alignCol({ key: 'documentNumber', label: 'Doc #', render: (r) => <span className="font-bold">{r.documentNumber}</span> }),
                alignCol({ key: 'documentDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate) }),
                alignCol({ key: 'warehouse', label: 'Godown', render: (r) => r.warehouse?.name || '—' }),
                alignCol({ key: 'totalWeightKg', label: 'Weight (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold', render: (r) => `${fmt2(r.totalWeightKg)} KG` }),
                alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
                alignCol({
                  key: 'actions',
                  label: 'Action',
                  align: 'right',
                  render: (r) =>
                    r.status === 'POSTED' && can('inventory.document.reverse') ? (
                      <Button size="xs" variant="danger" icon={LuRotateCcw} onClick={() => setReverseDoc(r)}>Reverse</Button>
                    ) : null,
                }),
              ]}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reverseDoc)}
        onClose={() => setReverseDoc(null)}
        onConfirm={async (reason) => {
          try {
            await dispatch(reverseStockDocumentThunk({ id: reverseDoc.id, reason })).unwrap();
            setReverseDoc(null);
            loadDocuments();
          } catch (err) {
            dispatch(pushToast({ type: 'error', message: err?.message || 'Reversal failed.' }));
          }
        }}
        loading={saving}
        title="Reverse Stock Document"
        message={`Reverse ${reverseDoc?.documentNumber}? Stock movements will be reversed atomically.`}
        confirmLabel="Confirm Reversal"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
