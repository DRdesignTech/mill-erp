import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuCircleCheck,
  LuCircleX,
  LuBan,
  LuPrinter,
  LuSend,
  LuRefreshCw,
  LuPaperclip,
  LuUpload,
  LuDownload,
} from 'react-icons/lu';
import { insightService } from '@/services/insightService';
import { triggerBlobDownload } from '@/services/apiClient';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { fetchPurchasesThunk } from '@/store/thunks/purchaseThunks';
import {
  fetchPaymentsThunk,
  fetchPaymentByIdThunk,
  savePaymentThunk,
  submitPaymentThunk,
  approvePaymentThunk,
  rejectPaymentThunk,
  cancelPaymentThunk,
  allocatePaymentThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { TODAY_ISO } from '@/utils/constants';
import { isNotFutureDate } from '@/utils/validators';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import PrintLayout from '@/components/shared/PrintLayout';
import AttachmentViewer from '@/components/shared/AttachmentViewer';

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

const UI_STATUS_TO_API = {
  Draft: 'DRAFT',
  'Pending Approval': 'PENDING_APPROVAL',
  Approved: 'APPROVED',
  Rejected: 'REJECTED',
  Cancelled: 'CANCELLED',
};

export default function PaymentsPage() {
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();
  const fileInputRef = useRef(null);

  const payments = useSelector((state) => state.salesFinance.payments);
  const selectedPayment = useSelector((state) => state.salesFinance.selectedPayment);
  const loading = useSelector((state) => state.salesFinance.loading);
  const purchases = useSelector((state) => state.purchases.purchases.filter((p) => p.rawStatus === 'APPROVED' || p.status === 'Approved'));
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);

  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ type: 'ALL', status: 'ALL', pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState(null);
  const [allocPurchaseId, setAllocPurchaseId] = useState('');
  const [allocAmountPaise, setAllocAmountPaise] = useState(0);
  const [allocSaving, setAllocSaving] = useState(false);
  const [printVoucher, setPrintVoucher] = useState(null);
  const [actionDialog, setActionDialog] = useState(null); // { mode: 'reject' | 'cancel', row }
  const [form, setForm] = useState({
    payeeType: 'VENDOR',
    date: todayCalendarIso(),
    partyId: '',
    purchaseId: '',
    amountPaise: 2500000,
    submitNow: true,
    payment: { mode: 'NEFT', companyBankAccountId: null, bankAccountId: '', transactionId: '', rrn: '', utr: '', remarks: '' },
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadList = () => {
    const params = { pageSize: 100 };
    if (filters.type !== 'ALL') params.payeeType = filters.type;
    if (filters.status !== 'ALL') params.status = UI_STATUS_TO_API[filters.status] || filters.status;
    if (filters.q) params.q = filters.q;
    dispatch(fetchPaymentsThunk(params));
  };

  useEffect(() => {
    if (can('vendors.view')) dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    if (can('customers.view')) dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    if (can('purchases.view')) dispatch(fetchPurchasesThunk({ status: 'APPROVED', pageSize: 100 }));
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.type, filters.status, filters.q]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return payments
      .map((p) => ({
        ...p,
        partyName:
          p.party?.name ||
          (p.partyType === 'customer' ? customersMap[p.partyId]?.name : vendorsMap[p.partyId]?.name) ||
          p.partyId,
      }))
      .filter((p) => {
        if (filters.type !== 'ALL' && p.payeeType !== filters.type) return false;
        if (filters.status !== 'ALL' && p.status !== filters.status) return false;
        if (
          q &&
          !(p.voucherNumber || '').toLowerCase().includes(q) &&
          !(p.partyName || '').toLowerCase().includes(q) &&
          !(p.utr || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [payments, vendorsMap, customersMap, filters]);

  const submitSave = async (extra = {}) => {
    setError('');
    if (!form.partyId) return setError('Select a party.');
    if (!isNotFutureDate(form.date)) return setError('Payment date cannot be in the future.');
    if (!(form.amountPaise > 0)) return setError('Amount must be greater than 0.');

    setSaving(true);
    try {
      await dispatch(
        savePaymentThunk({
          payeeType: form.payeeType,
          partyId: form.partyId,
          paymentDate: form.date,
          amount: (form.amountPaise / 100).toFixed(2),
          paymentMode: salesFinanceService.toApiMode(form.payment.mode),
          companyBankAccountId:
            form.payment.mode === 'Cash'
              ? null
              : form.payment.companyBankAccountId || form.payment.bankAccountId || null,
          transactionId: form.payment.transactionId?.trim() || null,
          rrn: form.payment.rrn?.trim() || null,
          utr: form.payment.utr?.trim() || null,
          transactionDate: form.date,
          instrumentNumber: form.payment.instrumentNumber?.trim() || null,
          instrumentDate: form.payment.instrumentDate || null,
          remarks: form.payment.remarks?.trim() || null,
          allocations:
            form.payeeType === 'VENDOR' && form.purchaseId
              ? [{ purchaseId: form.purchaseId, amount: (form.amountPaise / 100).toFixed(2) }]
              : undefined,
          submit: form.submitNow,
          ...extra,
        })
      ).unwrap();
      setOpen(false);
    } catch (err) {
      if (err?.details?.requiresAcknowledgement && !extra.acknowledgeWarnings) {
        const ok = window.confirm(`${err.details.warnings?.join('\n') || err.message}\n\nProceed anyway?`);
        if (ok) return submitSave({ ...extra, acknowledgeWarnings: true });
      } else if (err?.code === 'DUPLICATE_PAYMENT_REFERENCE' && !extra.confirmDuplicate) {
        const ok = window.confirm(`${err.message}\n\nConfirm duplicate payment reference?`);
        if (ok) return submitSave({ ...extra, confirmDuplicate: true });
      } else {
        setError(err?.message || 'Failed to save payment');
      }
    } finally {
      setSaving(false);
    }
  };

  const payCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    payCol({ key: 'voucherNumber', label: 'Payment #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber || 'DRAFT'}</span> }),
    payCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    payCol({ key: 'paymentType', label: 'Type', render: (r) => renderTruncated(r.paymentType, 'max-w-[85px] xl:max-w-[130px]') }),
    payCol({ key: 'partyName', label: 'Vendor / Payee', sortable: true, render: (r) => renderTruncated(r.partyName, 'max-w-[80px] xl:max-w-[155px] 2xl:max-w-[210px]') }),
    payCol({ key: 'mode', label: 'Mode' }),
    payCol({
      key: 'utr',
      label: 'RRN / UTR',
      cellClassName: 'tabular-nums-slashed',
      exportValue: (r) => r.utr || r.rrn || r.transactionId || '—',
      render: (r) => renderTruncated(r.utr || r.rrn || r.transactionId || '—', 'max-w-[75px] xl:max-w-[125px]'),
    }),
    payCol({
      key: 'amountPaise',
      label: 'Amount',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.amountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.amountPaise || 0), 0)),
    }),
    payCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    payCol({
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
            icon={LuPaperclip}
            onClick={() => {
              setDetailTarget(r);
              dispatch(fetchPaymentByIdThunk(r.id));
            }}
            title="Details & Attachments"
          />
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPrinter}
            onClick={() => setPrintVoucher(r)}
            aria-label="Print"
            title="Print"
          />
          {can('payments.create') && (r.rawStatus === 'DRAFT' || r.rawStatus === 'REJECTED') && (
            <Button
              size="xs"
              variant="outline"
              className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3 [&>svg]:w-3"
              icon={LuSend}
              onClick={() => dispatch(submitPaymentThunk({ id: r.id }))}
            >
              Submit
            </Button>
          )}
          {can('payments.approve') && r.rawStatus === 'PENDING_APPROVAL' && (
            <>
              <Button
                size="xs"
                variant="outline"
                className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuCircleCheck}
                onClick={() => dispatch(approvePaymentThunk(r.id))}
              >
                Approve
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 text-danger [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuCircleX}
                onClick={() => setActionDialog({ mode: 'reject', row: r })}
                title="Reject"
              />
            </>
          )}
          {can('payments.cancel') && r.rawStatus !== 'CANCELLED' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuBan}
              onClick={() => setActionDialog({ mode: 'cancel', row: r })}
              aria-label="Cancel"
              title="Cancel"
            />
          )}
        </div>
      ),
    }),
  ];

  const activeDetail = selectedPayment?.id === detailTarget?.id ? selectedPayment : detailTarget;

  return (
    <div>
      <PageHeader
        title="Vendor Payments, Advances & Customer Refunds"
        subtitle="Outgoing settlements, purchase allocations, and customer refunds posted to the ledger"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadList}>
              Refresh
            </Button>
            {can('payments.create') && (
              <Button
                size="sm"
                icon={LuPlus}
                onClick={() => {
                  setError('');
                  setForm((prev) => ({ ...prev, partyId: prev.partyId || vendors[0]?.id || '' }));
                  setOpen(true);
                }}
              >
                New Payment Voucher
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search voucher #, UTR, or party..." onReset={resetFilters}>
        <Select
          value={filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Payee Types' },
            { value: 'VENDOR', label: 'Vendor Payment' },
            { value: 'CUSTOMER', label: 'Customer Refund' },
          ]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Draft', label: 'Draft' },
            { value: 'Pending Approval', label: 'Pending Approval' },
            { value: 'Approved', label: 'Approved' },
            { value: 'Rejected', label: 'Rejected' },
            { value: 'Cancelled', label: 'Cancelled' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="payments"
        scrollClassName="overflow-x-auto"
        showTotals
        exportFileName="mill-erp-payments"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Outgoing Payment / Refund" size="lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitSave();
          }}
          className="space-y-3"
        >
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Voucher Type"
              options={[
                { value: 'VENDOR', label: 'Vendor Payment' },
                ...(can('payments.refund.create') ? [{ value: 'CUSTOMER', label: 'Customer Refund' }] : []),
              ]}
              value={form.payeeType}
              onChange={(e) =>
                setForm({
                  ...form,
                  payeeType: e.target.value,
                  partyId: e.target.value === 'CUSTOMER' ? customers[0]?.id || '' : vendors[0]?.id || '',
                  purchaseId: '',
                })
              }
            />
            <Select
              label={form.payeeType === 'CUSTOMER' ? 'Customer' : 'Vendor'}
              required
              options={(form.payeeType === 'CUSTOMER' ? customers : vendors).map((p) => ({ value: p.id, label: p.name }))}
              value={form.partyId}
              onChange={(e) => setForm({ ...form, partyId: e.target.value, purchaseId: '' })}
            />
            <Input
              label="Payment Date"
              required
              type="date"
              max={todayCalendarIso()}
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
          {form.payeeType === 'VENDOR' && (
            <Select
              label="Allocate to Purchase (Optional)"
              placeholder="On Account / Advance"
              value={form.purchaseId}
              onChange={(e) => setForm({ ...form, purchaseId: e.target.value })}
              options={purchases
                .filter((p) => p.vendorId === form.partyId)
                .map((p) => ({ value: p.id, label: `${p.voucherNumber} (${formatINR(p.finalAmountPaise)})` }))}
            />
          )}
          <div className="max-w-xs">
            <MoneyInput label="Payment Amount" required valuePaise={form.amountPaise} onChangePaise={(p) => setForm({ ...form, amountPaise: p })} />
          </div>
          <PaymentDetailsForm value={form.payment} onChange={(v) => setForm({ ...form, payment: v })} />
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={form.submitNow}
              onChange={(e) => setForm({ ...form, submitNow: e.target.checked })}
            />
            Submit for approval immediately upon saving
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeDetail)}
        onClose={() => {
          setDetailTarget(null);
          setAllocPurchaseId('');
          setAllocAmountPaise(0);
        }}
        title={`Payment ${activeDetail?.voucherNumber || ''} — Settlements & Attachments`}
        size="lg"
      >
        {activeDetail && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <p><strong>Party:</strong> {activeDetail.partyName || activeDetail.party?.name}</p>
                <p className="text-muted">Allocated: {formatINR(activeDetail.allocatedPaise)} • Unallocated: {formatINR(activeDetail.unallocatedPaise)}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  icon={LuDownload}
                  onClick={async () => {
                    try {
                      const { blob, filename } = await insightService.downloadPaymentPdf(
                        activeDetail.id,
                        `${activeDetail.voucherNumber || 'payment'}.pdf`
                      );
                      triggerBlobDownload(blob, filename);
                    } catch (err) {
                      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to download voucher PDF.' }));
                    }
                  }}
                >
                  Voucher PDF
                </Button>
                {canAny(['payments.attachments.upload', 'payments.create']) && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      await salesFinanceService.uploadPaymentAttachment(activeDetail.id, file);
                      dispatch(fetchPaymentByIdThunk(activeDetail.id));
                      dispatch(pushToast({ type: 'success', title: 'Uploaded', message: file.name }));
                    }}
                  />
                  <Button size="xs" variant="outline" icon={LuUpload} onClick={() => fileInputRef.current?.click()}>
                    Upload Proof
                  </Button>
                </>
              )}
              </div>
            </div>

            {activeDetail.payeeType === 'VENDOR' && (
              <div className="rounded-lg border border-border p-3 space-y-2">
                <p className="font-bold text-main">Purchase Allocations</p>
                {(activeDetail.allocations || []).length > 0 ? (
                  <div className="space-y-1.5">
                    {activeDetail.allocations.map((alloc) => (
                      <div key={alloc.id} className="flex items-center justify-between gap-2 rounded bg-surface-alt px-2.5 py-1.5">
                        <div>
                          <span className="font-semibold">{alloc.targetNumber || alloc.purchaseNumber || alloc.targetId}</span>
                          <span className="ml-2 text-muted">{formatINR(Math.round(Number(alloc.amount || 0) * 100))}</span>
                          {alloc.status && <span className="ml-2 text-[11px] text-muted">({alloc.status})</span>}
                        </div>
                        {canAny(['payments.allocate', 'payments.edit']) &&
                          activeDetail.rawStatus === 'APPROVED' &&
                          alloc.status !== 'REVERSED' && (
                            <Button
                              size="xs"
                              variant="ghost"
                              className="text-danger"
                              disabled={allocSaving}
                              onClick={async () => {
                                const reason = window.prompt('Reason for deallocation (min 3 characters):');
                                if (!reason || reason.trim().length < 3) return;
                                setAllocSaving(true);
                                try {
                                  await salesFinanceService.deallocatePayment(activeDetail.id, {
                                    settlementId: alloc.id,
                                    reason: reason.trim(),
                                  });
                                  await dispatch(fetchPaymentByIdThunk(activeDetail.id));
                                  loadList();
                                  dispatch(pushToast({ type: 'info', title: 'Allocation Reversed', message: alloc.targetNumber || '' }));
                                } catch (err) {
                                  dispatch(pushToast({ type: 'error', title: 'Deallocation Failed', message: err?.message || 'Unable to deallocate.' }));
                                } finally {
                                  setAllocSaving(false);
                                }
                              }}
                            >
                              Deallocate
                            </Button>
                          )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted">No purchase allocations linked yet.</p>
                )}

                {activeDetail.rawStatus === 'APPROVED' &&
                  (activeDetail.unallocatedPaise || 0) > 0 &&
                  canAny(['payments.allocate', 'payments.create']) && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!allocPurchaseId || allocAmountPaise <= 0) return;
                        setAllocSaving(true);
                        try {
                          await dispatch(
                            allocatePaymentThunk({
                              id: activeDetail.id,
                              allocations: [
                                {
                                  purchaseId: allocPurchaseId,
                                  amount: (allocAmountPaise / 100).toFixed(2),
                                },
                              ],
                            })
                          ).unwrap();
                          setAllocPurchaseId('');
                          setAllocAmountPaise(0);
                          await dispatch(fetchPaymentByIdThunk(activeDetail.id));
                          loadList();
                        } finally {
                          setAllocSaving(false);
                        }
                      }}
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-border items-end"
                    >
                      <Select
                        label="Allocate to Purchase"
                        placeholder="Select purchase"
                        value={allocPurchaseId}
                        onChange={(e) => setAllocPurchaseId(e.target.value)}
                        options={purchases
                          .filter((p) => p.vendorId === activeDetail.partyId)
                          .map((p) => ({ value: p.id, label: `${p.voucherNumber} (${formatINR(p.finalAmountPaise)})` }))}
                      />
                      <MoneyInput
                        label="Allocate Amount"
                        valuePaise={allocAmountPaise}
                        onChangePaise={setAllocAmountPaise}
                      />
                      <Button type="submit" size="xs" loading={allocSaving} disabled={!allocPurchaseId || allocAmountPaise <= 0}>
                        Allocate
                      </Button>
                    </form>
                  )}
              </div>
            )}

            <AttachmentViewer
              attachments={activeDetail.attachments || []}
              emptyText="No payment proof uploaded yet."
              customGetUrl={(att) => salesFinanceService.getPaymentAttachmentUrl(activeDetail.id, att.id)}
              onDelete={async (att) => {
                await salesFinanceService.deletePaymentAttachment(activeDetail.id, att.id);
                dispatch(fetchPaymentByIdThunk(activeDetail.id));
              }}
            />
          </div>
        )}
      </Modal>

      <Modal open={Boolean(printVoucher)} onClose={() => setPrintVoucher(null)} title="Payment Voucher Print View" size="lg">
        {printVoucher && (
          <PrintLayout documentTitle={printVoucher.paymentType} voucherNumber={printVoucher.voucherNumber}>
            <div className="text-xs space-y-2">
              <p><strong>Paid To:</strong> {printVoucher.partyName}</p>
              <p><strong>Date:</strong> {formatDate(printVoucher.date)}</p>
              <p><strong>Mode:</strong> {printVoucher.mode} {printVoucher.utr ? `(UTR: ${printVoucher.utr})` : ''}</p>
              <p className="text-base font-bold pt-2 tabular-nums-slashed">Amount Paid: {formatINR(printVoucher.amountPaise)}</p>
              {printVoucher.remarks && <p className="text-muted">Remarks: {printVoucher.remarks}</p>}
            </div>
          </PrintLayout>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(actionDialog)}
        onClose={() => setActionDialog(null)}
        onConfirm={async (reason) => {
          const { mode, row } = actionDialog;
          if (mode === 'reject') await dispatch(rejectPaymentThunk({ id: row.id, comment: reason })).unwrap();
          else await dispatch(cancelPaymentThunk({ id: row.id, reason })).unwrap();
          setActionDialog(null);
        }}
        title={
          actionDialog?.mode === 'reject'
            ? `Reject ${actionDialog?.row?.voucherNumber || ''}`
            : `Cancel ${actionDialog?.row?.voucherNumber || ''}`
        }
        message={
          actionDialog?.mode === 'reject'
            ? 'Enter rejection comments (min 3 characters).'
            : 'Cancel this payment voucher and reverse ledger entries?'
        }
        confirmLabel={actionDialog?.mode === 'reject' ? 'Reject' : 'Cancel Payment'}
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
