import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuRefreshCw, LuRotateCcw } from 'react-icons/lu';
import {
  productsSelectors,
  warehousesSelectors,
  fetchProductsThunk,
  fetchWarehousesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchStockLedgerThunk,
  fetchMovementSummaryThunk,
  fetchStockDocumentsThunk,
  fetchStockDocumentByIdThunk,
  createDispatchThunk,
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
import StatCard from '@/components/shared/StatCard';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import WeightInput from '@/components/shared/WeightInput';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ModalLoader from '@/components/ui/ModalLoader';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const MOVEMENT_TYPES = [
  'OPENING',
  'PICKUP_RECEIPT',
  'PURCHASE_RETURN',
  'DISPATCH',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'REVERSAL',
];

const UNIT_TO_API = { KG: 'KG', Quintal: 'QUINTAL', Ton: 'TON', Bags: 'BAG', Bag: 'BAG' };

export default function StockMovementsPage() {
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  const ledger = useSelector((state) => state.inventory.ledger);
  const ledgerMeta = useSelector((state) => state.inventory.ledgerMeta);
  const summary = useSelector((state) => state.inventory.movementSummary);
  const documents = useSelector((state) => state.inventory.documents);
  const selectedDocument = useSelector((state) => state.inventory.selectedDocument);
  const loading = useSelector((state) => state.inventory.loading);
  const saving = useSelector((state) => state.inventory.saving);

  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);

  const { filters, setFilter, resetFilters } = useTableFilters({
    warehouseId: 'ALL',
    productId: 'ALL',
    movementType: 'ALL',
    from: '',
    to: '',
    pageSize: 15,
  });

  const [tab, setTab] = useState('ledger'); // 'ledger' | 'documents'
  const [dispatchModal, setDispatchModal] = useState(false);
  const [docDetailModal, setDocDetailModal] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [reverseDoc, setReverseDoc] = useState(null);
  const [form, setForm] = useState({
    documentDate: TODAY_ISO,
    productId: '',
    warehouseId: '',
    quantity: '5',
    unit: 'Quintal',
    reference: '',
    reason: '',
  });

  const loadLedger = () => {
    const params = { page: filters.page, pageSize: filters.pageSize };
    if (filters.warehouseId !== 'ALL') params.warehouseId = filters.warehouseId;
    if (filters.productId !== 'ALL') params.productId = filters.productId;
    if (filters.movementType !== 'ALL') params.movementType = filters.movementType;
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
    if (filters.q) params.q = filters.q;

    dispatch(fetchStockLedgerThunk(params));
    dispatch(fetchMovementSummaryThunk({
      warehouseId: params.warehouseId,
      productId: params.productId,
      from: params.from,
      to: params.to,
    }));
    dispatch(fetchStockDocumentsThunk({ pageSize: 50 }));
  };

  useEffect(() => {
    dispatch(fetchProductsThunk({ pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
  }, [dispatch]);

  useEffect(() => {
    loadLedger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, filters.page, filters.pageSize, filters.warehouseId, filters.productId, filters.movementType, filters.from, filters.to]);

  const effectiveDispatchForm = {
    ...form,
    productId: form.productId || products[0]?.id || '',
    warehouseId: form.warehouseId || (warehouses.find((w) => w.isDefault) || warehouses[0])?.id || '',
  };

  const handleDispatchSave = async (e) => {
    e.preventDefault();
    if (!effectiveDispatchForm.reason.trim() || effectiveDispatchForm.reason.trim().length < 3) {
      dispatch(pushToast({ type: 'error', message: 'Enter dispatch reason (min 3 chars).' }));
      return;
    }
    try {
      await dispatch(
        createDispatchThunk({
          documentDate: effectiveDispatchForm.documentDate,
          warehouseId: effectiveDispatchForm.warehouseId,
          reason: effectiveDispatchForm.reason.trim(),
          reference: effectiveDispatchForm.reference?.trim() || null,
          lines: [
            {
              productId: effectiveDispatchForm.productId,
              quantity: effectiveDispatchForm.quantity,
              unit: UNIT_TO_API[effectiveDispatchForm.unit] || 'QUINTAL',
            },
          ],
        })
      ).unwrap();
      setDispatchModal(false);
      setForm((prev) => ({ ...prev, reference: '', reason: '' }));
      loadLedger();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Dispatch failed.' }));
    }
  };

  const hasRunningBalance = filters.warehouseId !== 'ALL' && filters.productId !== 'ALL';

  const ledgerColumns = [
    alignCol({ key: 'movementDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.movementDate) }),
    alignCol({
      key: 'movementType',
      label: 'Type',
      render: (r) => (
        <Badge variant={Number(r.quantityKg) >= 0 ? 'success' : 'warning'} className={COMPACT_BADGE}>
          {r.movementType}
        </Badge>
      ),
    }),
    alignCol({ key: 'sourceNumber', label: 'Doc / Ref #', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => r.sourceNumber || '—' }),
    alignCol({ key: 'product', label: 'Variety', render: (r) => renderTruncated(r.product?.name || r.productId, 'max-w-[110px] xl:max-w-[180px]') }),
    alignCol({ key: 'warehouse', label: 'Godown', render: (r) => renderTruncated(r.warehouse?.name || r.warehouseId, 'max-w-[110px] xl:max-w-[180px]') }),
    alignCol({
      key: 'entered',
      label: 'Entered Qty',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${r.enteredQuantity} ${r.enteredUnit}`,
    }),
    alignCol({
      key: 'quantityKg',
      label: 'Delta (KG)',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => (
        <span className={`font-bold ${Number(r.quantityKg) >= 0 ? 'text-success' : 'text-danger'}`}>
          {Number(r.quantityKg) >= 0 ? `+${r.quantityKg}` : r.quantityKg} KG
        </span>
      ),
    }),
    ...(hasRunningBalance
      ? [
          alignCol({
            key: 'runningBalanceKg',
            label: 'Running Bal (KG)',
            align: 'right',
            cellClassName: 'tabular-nums-slashed font-bold',
            render: (r) => `${r.runningBalanceKg ?? '0.000'} KG`,
          }),
        ]
      : []),
    alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason || '—', 'max-w-[130px] xl:max-w-[210px]') }),
  ];

  return (
    <div>
      <PageHeader
        title="Stock Ledger & Dispatches"
        subtitle="Immutable chronological stock movements (select Godown + Variety to view running balance)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadLedger}>
              Refresh
            </Button>
            {canAny(['inventory.dispatch', 'inventory.edit']) && (
              <Button size="sm" icon={LuPlus} onClick={() => setDispatchModal(true)}>
                Record Dispatch
              </Button>
            )}
          </div>
        }
      />

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <StatCard label="Total Inward (Filtered)" value={`${summary.totalInwardKg} KG`} tone="success" />
          <StatCard label="Total Outward (Filtered)" value={`${summary.totalOutwardKg} KG`} tone="warning" />
          <StatCard label="Net Change (Filtered)" value={`${summary.netChangeKg} KG`} tone="info" />
        </div>
      )}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        className="mb-4"
        tabs={[
          { key: 'ledger', label: 'Stock Movements Ledger', count: ledgerMeta?.total ?? ledger.length },
          { key: 'documents', label: 'Stock Documents (Reverse)', count: documents.length },
        ]}
      />

      {tab === 'ledger' && (
        <>
          <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search doc #, variety, reason..." onReset={resetFilters}>
            <Select
              value={filters.warehouseId}
              onChange={(e) => setFilter('warehouseId', e.target.value)}
              options={[{ value: 'ALL', label: 'All Godowns' }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]}
            />
            <Select
              value={filters.productId}
              onChange={(e) => setFilter('productId', e.target.value)}
              options={[{ value: 'ALL', label: 'All Varieties' }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
            <Select
              value={filters.movementType}
              onChange={(e) => setFilter('movementType', e.target.value)}
              options={[{ value: 'ALL', label: 'All Types' }, ...MOVEMENT_TYPES.map((t) => ({ value: t, label: t }))]}
            />
          </FilterBar>

          <DataTable
            columns={ledgerColumns}
            data={ledger}
            page={filters.page}
            pageSize={filters.pageSize}
            onPageChange={(p) => setFilter('page', p)}
            onPageSizeChange={(size) => setFilter('pageSize', size)}
            pageSizeOptions={[15, 25, 50]}
            alwaysShowPagination
            itemLabel="movements"
            scrollClassName="overflow-x-auto"
            exportFileName="mill-erp-stock-ledger"
          />
        </>
      )}

      {tab === 'documents' && (
        <DataTable
          data={documents}
          alwaysShowPagination
          itemLabel="documents"
          scrollClassName="overflow-x-auto"
          onRowClick={(r) => {
            setDocDetailModal(true);
            setDocLoading(true);
            dispatch(fetchStockDocumentByIdThunk(r.id)).finally(() => setDocLoading(false));
          }}
          columns={[
            alignCol({ key: 'documentNumber', label: 'Document #', render: (r) => <span className="font-bold">{r.documentNumber || 'Draft'}</span> }),
            alignCol({ key: 'type', label: 'Type' }),
            alignCol({ key: 'documentDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate) }),
            alignCol({ key: 'totalWeightKg', label: 'Weight (KG)', align: 'right', cellClassName: 'tabular-nums-slashed font-semibold' }),
            alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
            alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason || '—', 'max-w-[160px] xl:max-w-[240px]') }),
            alignCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) =>
                r.status === 'POSTED' && can('inventory.document.reverse') ? (
                  <Button size="xs" variant="danger" icon={LuRotateCcw} onClick={(e) => { e.stopPropagation(); setReverseDoc(r); }}>
                    Reverse
                  </Button>
                ) : (
                  <span className="text-xs text-muted">{r.reverseReason || '—'}</span>
                ),
            }),
          ]}
        />
      )}

      <Modal open={docDetailModal} onClose={() => setDocDetailModal(false)} title={`Stock Document — ${docLoading ? 'Loading...' : (selectedDocument?.documentNumber || '')}`} size="lg">
        {docLoading ? (
          <ModalLoader title="Fetching stock document..." subtitle="Loading movement lines and document summary" />
        ) : selectedDocument ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded border border-border p-3 bg-surface-alt/40">
              <p><strong>Type:</strong> {selectedDocument.type}</p>
              <p><strong>Date:</strong> {formatDate(selectedDocument.documentDate)}</p>
              <p><strong>Weight:</strong> {selectedDocument.totalWeightKg} KG</p>
              <p><strong>Status:</strong> <Badge status={selectedDocument.status} /></p>
            </div>
            {selectedDocument.reason && <p className="text-muted"><strong>Reason:</strong> {selectedDocument.reason}</p>}
            {(selectedDocument.lines || []).length > 0 && (
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-alt border-b border-border">
                    <tr>
                      <th className="p-2 text-left">Variety</th>
                      <th className="p-2 text-right">Qty</th>
                      <th className="p-2 text-right">Weight (KG)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {selectedDocument.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="p-2 font-medium">{l.product?.name || l.productId}</td>
                        <td className="p-2 text-right">{l.quantity} {l.unit}</td>
                        <td className="p-2 text-right font-semibold">{l.weightKg} KG</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">Loading document details...</p>
        )}
      </Modal>

      <Modal open={dispatchModal} onClose={() => setDispatchModal(false)} title="Record Outward Stock Dispatch" size="md">
        <form onSubmit={handleDispatchSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Dispatch Date" type="date" required value={effectiveDispatchForm.documentDate} onChange={(e) => setForm({ ...effectiveDispatchForm, documentDate: e.target.value })} />
            <Select label="Godown" required options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={effectiveDispatchForm.warehouseId} onChange={(e) => setForm({ ...effectiveDispatchForm, warehouseId: e.target.value })} />
          </div>
          <Select label="Product Variety" required options={products.map((p) => ({ value: p.id, label: p.name }))} value={effectiveDispatchForm.productId} onChange={(e) => setForm({ ...effectiveDispatchForm, productId: e.target.value })} />
          <WeightInput quantity={effectiveDispatchForm.quantity} unit={effectiveDispatchForm.unit} onQuantityChange={(q) => setForm({ ...effectiveDispatchForm, quantity: q })} onUnitChange={(u) => setForm({ ...effectiveDispatchForm, unit: u })} required />
          <Input label="Reference / Slip #" value={effectiveDispatchForm.reference} onChange={(e) => setForm({ ...effectiveDispatchForm, reference: e.target.value })} />
          <Input label="Mandatory Dispatch Reason" required value={effectiveDispatchForm.reason} onChange={(e) => setForm({ ...effectiveDispatchForm, reason: e.target.value })} placeholder="Milling batch issue / customer dispatch..." />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDispatchModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Post Dispatch</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reverseDoc)}
        onClose={() => setReverseDoc(null)}
        onConfirm={async (reason) => {
          try {
            await dispatch(reverseStockDocumentThunk({ id: reverseDoc.id, reason })).unwrap();
            setReverseDoc(null);
            loadLedger();
          } catch (err) {
            dispatch(pushToast({ type: 'error', message: err?.message || 'Reversal failed.' }));
          }
        }}
        loading={saving}
        title="Reverse Stock Document"
        message={`Reverse ${reverseDoc?.documentNumber}? This appends an equal and opposite REVERSAL entry in stock_movements.`}
        confirmLabel="Confirm Reversal"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
