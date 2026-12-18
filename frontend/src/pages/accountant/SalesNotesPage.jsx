import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import { LuPlus, LuSend, LuCircleCheck, LuCircleX, LuBan, LuRefreshCw, LuEye } from 'react-icons/lu';
import * as salesFinanceService from '@/services/salesFinanceService';
import { customersSelectors, vendorsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk, fetchWarehousesThunk } from '@/store/thunks/masterThunks';
import { fetchPurchasesThunk } from '@/store/thunks/purchaseThunks';
import {
  fetchNotesThunk,
  createNoteThunk,
  submitNoteThunk,
  approveNoteThunk,
  rejectNoteThunk,
  cancelNoteThunk,
  fetchSalesReturnsThunk,
  createSalesReturnThunk,
  submitSalesReturnThunk,
  approveSalesReturnThunk,
  rejectSalesReturnThunk,
  cancelSalesReturnThunk,
  fetchSalesInvoicesThunk,
} from '@/store/thunks/salesFinanceThunks';
import { TODAY_ISO, GST_RATES } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

const REASON_CATEGORIES = [
  { value: 'RATE_DIFFERENCE', label: 'Rate Difference' },
  { value: 'WEIGHT_DIFFERENCE', label: 'Weight Difference' },
  { value: 'QUALITY_DEDUCTION', label: 'Quality Deduction' },
  { value: 'SHORTAGE', label: 'Shortage' },
  { value: 'GOODS_RETURN', label: 'Goods Return' },
  { value: 'OTHER', label: 'Other' },
];

export default function SalesNotesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  const initialTab = location.pathname.includes('notes') ? 'notes' : 'returns';
  const [tab, setTab] = useState(initialTab);

  const notes = useSelector((state) => state.salesFinance.notes);
  const salesReturns = useSelector((state) => state.salesFinance.salesReturns);
  const invoices = useSelector((state) => state.salesFinance.invoices.filter((i) => i.rawStatus === 'APPROVED'));
  const purchases = useSelector((state) => state.purchases.purchases.filter((p) => p.rawStatus === 'APPROVED'));
  const customers = useSelector(customersSelectors.selectAll);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);

  const { filters, setFilter } = useTableFilters({ pageSize: 10 });

  const [open, setOpen] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [allocTargetId, setAllocTargetId] = useState('');
  const [allocAmount, setAllocAmount] = useState('');
  const [allocSaving, setAllocSaving] = useState(false);
  const [actionDialog, setActionDialog] = useState(null); // { mode: 'reject' | 'cancel', row }
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [returnForm, setReturnForm] = useState({
    invoiceId: '',
    warehouseId: '',
    returnDate: todayCalendarIso(),
    invoiceLineId: '',
    quantity: '1',
    unit: 'QUINTAL',
    reason: '',
    submitNow: true,
  });

  const [noteForm, setNoteForm] = useState({
    noteType: 'SALES_CREDIT',
    noteDate: todayCalendarIso(),
    partyId: '',
    salesInvoiceId: '',
    purchaseId: '',
    reasonCategory: 'RATE_DIFFERENCE',
    taxableAmount: '5000',
    gstRate: '5',
    reason: '',
    submitNow: true,
  });

  const loadAll = () => {
    dispatch(fetchNotesThunk({ pageSize: 100 }));
    dispatch(fetchSalesReturnsThunk({ pageSize: 100 }));
  };

  useEffect(() => {
    if (can('customers.view')) dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    if (can('vendors.view')) dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    if (canAny(['sales.view', 'sales.invoice.view'])) dispatch(fetchSalesInvoicesThunk({ status: 'APPROVED', pageSize: 100 }));
    if (can('purchases.view')) dispatch(fetchPurchasesThunk({ status: 'APPROVED', pageSize: 100 }));
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedInvoice = invoices.find((i) => i.id === returnForm.invoiceId);
  const selectedInvoiceLines = selectedInvoice?.lines || [];

  const visibleRows = useMemo(() => (tab === 'returns' ? salesReturns : notes), [tab, salesReturns, notes]);

  const openDetailModal = async (row) => {
    setDetailData({ ...row, _kind: row.kind || (tab === 'returns' ? 'SALES_RETURN' : 'NOTE') });
    setAllocTargetId('');
    setAllocAmount('');
    setDetailLoading(true);
    try {
      const full =
        row.kind === 'SALES_RETURN' || tab === 'returns'
          ? await salesFinanceService.fetchSalesReturnById(row.id)
          : await salesFinanceService.fetchNoteById(row.id);
      setDetailData({ ...full, _kind: row.kind || (tab === 'returns' ? 'SALES_RETURN' : 'NOTE') });
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Failed to load detail', message: err?.message || 'Unable to load details.' }));
    } finally {
      setDetailLoading(false);
    }
  };

  const partyName = (r) => {
    if (r.party?.name) return r.party.name;
    if (r.customer?.name) return r.customer.name;
    if (r.partyType === 'vendor') return vendors.find((v) => v.id === r.partyId)?.name || r.partyId;
    return customers.find((c) => c.id === (r.partyId || r.customerId))?.name || r.partyId || r.customerId;
  };

  const handleSaveReturn = async (e) => {
    e.preventDefault();
    setError('');
    if (!returnForm.invoiceId || !returnForm.invoiceLineId) return setError('Select an approved invoice and item line.');
    if (!(Number(returnForm.quantity) > 0)) return setError('Return quantity must be > 0.');
    if (returnForm.reason.trim().length < 3) return setError('Reason (min 3 characters) is required.');

    setSaving(true);
    try {
      await dispatch(
        createSalesReturnThunk({
          invoiceId: returnForm.invoiceId,
          warehouseId: returnForm.warehouseId || warehouses[0]?.id || undefined,
          returnDate: returnForm.returnDate,
          reason: returnForm.reason.trim(),
          lines: [
            {
              invoiceLineId: returnForm.invoiceLineId,
              quantity: Number(returnForm.quantity),
              unit: returnForm.unit,
            },
          ],
          submit: returnForm.submitNow,
        })
      ).unwrap();
      setOpen(false);
    } catch (err) {
      setError(err?.message || 'Failed to create sales return');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNote = async (e) => {
    e.preventDefault();
    setError('');
    if (!noteForm.partyId) return setError('Select a party.');
    if (!(Number(noteForm.taxableAmount) > 0)) return setError('Taxable amount must be > 0.');
    if (noteForm.reason.trim().length < 3) return setError('Reason (min 3 characters) is required.');

    const isPurchaseNote = noteForm.noteType.startsWith('PURCHASE');
    setSaving(true);
    try {
      await dispatch(
        createNoteThunk({
          noteType: noteForm.noteType,
          noteDate: noteForm.noteDate,
          partyId: noteForm.partyId,
          salesInvoiceId: !isPurchaseNote && noteForm.salesInvoiceId ? noteForm.salesInvoiceId : undefined,
          purchaseId: isPurchaseNote && noteForm.purchaseId ? noteForm.purchaseId : undefined,
          reasonCategory: noteForm.reasonCategory,
          reason: noteForm.reason.trim(),
          taxableAmount: Number(noteForm.taxableAmount).toFixed(2),
          gstRate: Number(noteForm.gstRate || 0),
          submit: noteForm.submitNow,
        })
      ).unwrap();
      setOpen(false);
    } catch (err) {
      setError(err?.message || 'Failed to create note');
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'noteNumber', label: 'Number #', cellClassName: 'tabular-nums-slashed', render: (r) => <span className="font-bold">{r.noteNumber || 'DRAFT'}</span> }),
    alignCol({ key: 'noteTypeLabel', label: 'Type' }),
    alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    alignCol({ key: 'partyId', label: 'Party', render: (r) => renderTruncated(partyName(r), 'max-w-[110px] xl:max-w-[180px]') }),
    alignCol({ key: 'amountPaise', label: 'Total Amount', align: 'right', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => formatINR(r.amountPaise) }),
    alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[140px] xl:max-w-[240px]') }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    alignCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => {
        const isRet = r.kind === 'SALES_RETURN';
        const canApproveItem = isRet ? can('sales.return.approve') : can('notes.approve');
        const canCancelItem = isRet ? canAny(['sales.return.approve', 'sales.cancel']) : canAny(['notes.approve', 'sales.cancel']);
        return (
          <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              variant="ghost"
              icon={LuEye}
              onClick={() => openDetailModal(r)}
              title="View Details"
            />
            {(r.rawStatus === 'DRAFT' || r.rawStatus === 'REJECTED') && (
              <Button
                size="xs"
                variant="outline"
                icon={LuSend}
                onClick={() => dispatch(isRet ? submitSalesReturnThunk({ id: r.id }) : submitNoteThunk({ id: r.id }))}
              >
                Submit
              </Button>
            )}
            {canApproveItem && r.rawStatus === 'PENDING_APPROVAL' && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  icon={LuCircleCheck}
                  onClick={() => dispatch(isRet ? approveSalesReturnThunk({ id: r.id }) : approveNoteThunk({ id: r.id }))}
                >
                  Approve
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-danger"
                  icon={LuCircleX}
                  onClick={() => setActionDialog({ mode: 'reject', row: r })}
                />
              </>
            )}
            {canCancelItem && r.rawStatus !== 'CANCELLED' && (
              <Button
                size="xs"
                variant="ghost"
                icon={LuBan}
                onClick={() => setActionDialog({ mode: 'cancel', row: r })}
                title="Cancel"
              />
            )}
          </div>
        );
      },
    }),
  ];

  const isPurchaseNote = noteForm.noteType.startsWith('PURCHASE');

  return (
    <div>
      <PageHeader
        title="Sales Returns, Credit & Debit Notes"
        subtitle="Manage customer goods returns (with warehouse restocking) and Credit / Debit Notes"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} onClick={loadAll}>
              Refresh
            </Button>
            <Button
              size="sm"
              icon={LuPlus}
              onClick={() => {
                setError('');
                if (tab === 'returns') {
                  const firstInv = invoices[0];
                  setReturnForm((prev) => ({
                    ...prev,
                    invoiceId: firstInv?.id || '',
                    invoiceLineId: firstInv?.lines?.[0]?.id || '',
                    warehouseId: firstInv?.warehouseId || warehouses[0]?.id || '',
                    reason: '',
                  }));
                } else {
                  setNoteForm((prev) => ({
                    ...prev,
                    partyId: prev.partyId || customers[0]?.id || '',
                    reason: '',
                  }));
                }
                setOpen(true);
              }}
            >
              New {tab === 'returns' ? 'Sales Return' : 'Credit / Debit Note'}
            </Button>
          </div>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setFilter('page', 1);
          navigate(next === 'returns' ? '/sales/returns' : '/sales/notes', { replace: true });
        }}
        className="mb-4"
        tabs={[
          { key: 'returns', label: 'Sales Returns', count: salesReturns.length },
          { key: 'notes', label: 'Credit & Debit Notes', count: notes.length },
        ]}
      />

      <DataTable
        columns={columns}
        data={visibleRows}
        onRowClick={openDetailModal}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20]}
        alwaysShowPagination
        itemLabel="items"
        scrollClassName="overflow-x-auto"
        exportFileName={`mill-erp-${tab}`}
      />

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={tab === 'returns' ? 'New Sales Return' : 'New Credit / Debit Note'}
        size="md"
      >
        {tab === 'returns' ? (
          <form onSubmit={handleSaveReturn} className="space-y-3">
            {error && <p className="text-xs text-danger">{error}</p>}
            <Select
              label="Approved Sales Invoice"
              required
              placeholder="Select invoice"
              value={returnForm.invoiceId}
              onChange={(e) => {
                const inv = invoices.find((i) => i.id === e.target.value);
                setReturnForm({
                  ...returnForm,
                  invoiceId: e.target.value,
                  invoiceLineId: inv?.lines?.[0]?.id || '',
                  warehouseId: inv?.warehouseId || returnForm.warehouseId,
                });
              }}
              options={invoices.map((i) => ({
                value: i.id,
                label: `${i.invoiceNumber} — ${i.customer?.name || customers.find((c) => c.id === i.customerId)?.name || ''}`,
              }))}
            />
            <Select
              label="Invoice Line / Variety"
              required
              placeholder="Select product line"
              value={returnForm.invoiceLineId}
              onChange={(e) => setReturnForm({ ...returnForm, invoiceLineId: e.target.value })}
              options={selectedInvoiceLines.map((l) => ({
                value: l.id,
                label: `${l.productName} (${l.quantity} ${l.unit} @ ${formatINR(l.ratePaise)})`,
              }))}
            />
            <div className="grid grid-cols-3 gap-3">
              <Input label="Return Date" required type="date" value={returnForm.returnDate} onChange={(e) => setReturnForm({ ...returnForm, returnDate: e.target.value })} />
              <Input label="Quantity" required type="number" step="0.001" value={returnForm.quantity} onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })} />
              <Select label="Unit" options={['KG', 'QUINTAL', 'TON', 'BAG']} value={returnForm.unit} onChange={(e) => setReturnForm({ ...returnForm, unit: e.target.value })} />
            </div>
            <Select
              label="Restock Godown"
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              value={returnForm.warehouseId}
              onChange={(e) => setReturnForm({ ...returnForm, warehouseId: e.target.value })}
            />
            <Input label="Return Reason" required value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} />
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={returnForm.submitNow} onChange={(e) => setReturnForm({ ...returnForm, submitNow: e.target.checked })} />
              Submit for approval immediately
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Save Sales Return</Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSaveNote} className="space-y-3">
            {error && <p className="text-xs text-danger">{error}</p>}
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Note Type"
                options={[
                  { value: 'SALES_CREDIT', label: 'Sales Credit Note' },
                  { value: 'SALES_DEBIT', label: 'Sales Debit Note' },
                  { value: 'PURCHASE_DEBIT', label: 'Purchase Debit Note' },
                  { value: 'PURCHASE_CREDIT', label: 'Purchase Credit Note' },
                ]}
                value={noteForm.noteType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const nextIsPurch = nextType.startsWith('PURCHASE');
                  setNoteForm({
                    ...noteForm,
                    noteType: nextType,
                    partyId: nextIsPurch ? vendors[0]?.id || '' : customers[0]?.id || '',
                    salesInvoiceId: '',
                    purchaseId: '',
                  });
                }}
              />
              <Input label="Note Date" required type="date" value={noteForm.noteDate} onChange={(e) => setNoteForm({ ...noteForm, noteDate: e.target.value })} />
            </div>
            <Select
              label={isPurchaseNote ? 'Vendor' : 'Customer'}
              required
              options={(isPurchaseNote ? vendors : customers).map((p) => ({ value: p.id, label: p.name }))}
              value={noteForm.partyId}
              onChange={(e) => setNoteForm({ ...noteForm, partyId: e.target.value })}
            />
            {isPurchaseNote ? (
              <Select
                label="Purchase Reference (Optional)"
                placeholder="None / General"
                value={noteForm.purchaseId}
                onChange={(e) => setNoteForm({ ...noteForm, purchaseId: e.target.value })}
                options={purchases.filter((p) => p.vendorId === noteForm.partyId).map((p) => ({ value: p.id, label: `${p.voucherNumber} (${formatINR(p.finalAmountPaise)})` }))}
              />
            ) : (
              <Select
                label="Sales Invoice Reference (Optional)"
                placeholder="None / General"
                value={noteForm.salesInvoiceId}
                onChange={(e) => setNoteForm({ ...noteForm, salesInvoiceId: e.target.value })}
                options={invoices.filter((i) => i.customerId === noteForm.partyId).map((i) => ({ value: i.id, label: `${i.invoiceNumber} (${formatINR(i.grandTotalPaise)})` }))}
              />
            )}
            <div className="grid grid-cols-3 gap-3">
              <Select label="Category" options={REASON_CATEGORIES} value={noteForm.reasonCategory} onChange={(e) => setNoteForm({ ...noteForm, reasonCategory: e.target.value })} />
              <Input label="Taxable Amount (₹)" required type="number" step="0.01" value={noteForm.taxableAmount} onChange={(e) => setNoteForm({ ...noteForm, taxableAmount: e.target.value })} />
              <Select label="GST Rate (%)" options={GST_RATES.map((g) => ({ value: String(g), label: `${g}%` }))} value={String(noteForm.gstRate)} onChange={(e) => setNoteForm({ ...noteForm, gstRate: e.target.value })} />
            </div>
            <Input label="Reason" required value={noteForm.reason} onChange={(e) => setNoteForm({ ...noteForm, reason: e.target.value })} />
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={noteForm.submitNow} onChange={(e) => setNoteForm({ ...noteForm, submitNow: e.target.checked })} />
              Submit for approval immediately
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Save Note</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(detailData)}
        onClose={() => setDetailData(null)}
        title={detailData?._kind === 'SALES_RETURN' ? `Sales Return ${detailData?.returnNumber || ''}` : `Note ${detailData?.noteNumber || ''}`}
        size="md"
      >
        {detailData && (
          <div className="space-y-3 text-xs">
            {detailLoading && <p className="text-muted">Refreshing latest details from server...</p>}
            <div className="grid grid-cols-2 gap-2 rounded bg-surface-alt p-3">
              <div><strong>Number:</strong> {detailData.returnNumber || detailData.noteNumber || 'DRAFT'}</div>
              <div><strong>Status:</strong> <Badge status={detailData.status} /></div>
              <div><strong>Party:</strong> {partyName(detailData)}</div>
              <div><strong>Date:</strong> {formatDate(detailData.returnDate || detailData.noteDate)}</div>
              <div><strong>Amount:</strong> {formatINR(detailData.amountPaise || Math.round(Number(detailData.totalAmount || 0) * 100))}</div>
              {detailData._kind !== 'SALES_RETURN' && (
                <div><strong>Unallocated:</strong> {formatINR(Math.round(Number(detailData.unallocatedAmount || 0) * 100))}</div>
              )}
              {detailData.reason && (
                <div className="col-span-2"><strong>Reason:</strong> {detailData.reason}</div>
              )}
            </div>

            {detailData._kind === 'SALES_RETURN' && Array.isArray(detailData.lines) && detailData.lines.length > 0 && (
              <div className="rounded border border-border p-2.5 space-y-1">
                <p className="font-bold">Returned Items</p>
                {detailData.lines.map((line) => (
                  <div key={line.id} className="flex justify-between">
                    <span>{line.product?.name || line.productId} ({line.quantity} {line.unit})</span>
                    <span>{formatINR(Math.round(Number(line.lineTotal || 0) * 100))}</span>
                  </div>
                ))}
              </div>
            )}

            {detailData._kind !== 'SALES_RETURN' &&
              detailData.rawStatus === 'APPROVED' &&
              Number(detailData.unallocatedAmount || 0) > 0 &&
              (detailData.noteType === 'SALES_CREDIT' || detailData.noteType === 'PURCHASE_DEBIT') &&
              can('notes.approve') && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!allocTargetId || Number(allocAmount) <= 0) return;
                    setAllocSaving(true);
                    try {
                      const isPur = detailData.noteType === 'PURCHASE_DEBIT';
                      await salesFinanceService.allocateNote(detailData.id, [
                        {
                          ...(isPur ? { purchaseId: allocTargetId } : { invoiceId: allocTargetId }),
                          amount: Number(allocAmount).toFixed(2),
                        },
                      ]);
                      dispatch(pushToast({ type: 'success', title: 'Note Allocated', message: detailData.noteNumber || '' }));
                      const refreshed = await salesFinanceService.fetchNoteById(detailData.id);
                      setDetailData({ ...refreshed, _kind: 'NOTE' });
                      setAllocTargetId('');
                      setAllocAmount('');
                      loadAll();
                    } catch (err) {
                      dispatch(pushToast({ type: 'error', title: 'Allocation Failed', message: err?.message || 'Unable to allocate note.' }));
                    } finally {
                      setAllocSaving(false);
                    }
                  }}
                  className="rounded border border-border p-3 space-y-2"
                >
                  <p className="font-bold">Allocate Unadjusted Note Balance</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                    <Select
                      label={detailData.noteType === 'PURCHASE_DEBIT' ? 'Purchase Voucher' : 'Sales Invoice'}
                      required
                      placeholder="Select voucher"
                      value={allocTargetId}
                      onChange={(e) => setAllocTargetId(e.target.value)}
                      options={
                        detailData.noteType === 'PURCHASE_DEBIT'
                          ? purchases
                              .filter((p) => p.vendorId === detailData.partyId)
                              .map((p) => ({ value: p.id, label: `${p.voucherNumber} (${formatINR(p.finalAmountPaise)})` }))
                          : invoices
                              .filter((i) => i.customerId === detailData.partyId)
                              .map((i) => ({ value: i.id, label: `${i.invoiceNumber} (${formatINR(i.grandTotalPaise)})` }))
                      }
                    />
                    <Input
                      label="Amount (₹)"
                      type="number"
                      step="0.01"
                      required
                      value={allocAmount}
                      onChange={(e) => setAllocAmount(e.target.value)}
                    />
                    <Button type="submit" size="xs" loading={allocSaving}>Allocate</Button>
                  </div>
                </form>
              )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(actionDialog)}
        onClose={() => setActionDialog(null)}
        onConfirm={async (text) => {
          const { mode, row } = actionDialog;
          const isRet = row.kind === 'SALES_RETURN';
          try {
            if (mode === 'reject') {
              await dispatch(isRet ? rejectSalesReturnThunk({ id: row.id, comment: text }) : rejectNoteThunk({ id: row.id, comment: text })).unwrap();
            } else {
              await dispatch(isRet ? cancelSalesReturnThunk({ id: row.id, reason: text }) : cancelNoteThunk({ id: row.id, reason: text })).unwrap();
            }
            setActionDialog(null);
          } catch (err) {
            dispatch(pushToast({ type: 'error', title: 'Action failed', message: err?.message }));
          }
        }}
        title={`${actionDialog?.mode === 'reject' ? 'Reject' : 'Cancel'} ${actionDialog?.row?.noteNumber || ''}`}
        message="Enter reason (min 3 characters)."
        confirmLabel="Confirm"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
