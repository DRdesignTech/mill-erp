import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import {
  LuArrowLeft,
  LuCircleCheck,
  LuCircleX,
  LuBan,
  LuLandmark,
  LuSend,
  LuUpload,
  LuLink,
  LuUnlink,
  LuDownload,
} from 'react-icons/lu';
import { insightService } from '@/services/insightService';
import { triggerBlobDownload } from '@/services/apiClient';
import { customersSelectors } from '@/store/slices/mastersSlice';
import {
  fetchReceiptByIdThunk,
  fetchSalesInvoicesThunk,
  submitReceiptThunk,
  approveReceiptThunk,
  rejectReceiptThunk,
  cancelReceiptThunk,
  allocateReceiptThunk,
  deallocateReceiptThunk,
  uploadReceiptAttachmentThunk,
  deleteReceiptAttachmentThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { buildReceiptJournal } from '@/utils/accounting';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import PrintLayout from '@/components/shared/PrintLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import MoneyInput from '@/components/shared/MoneyInput';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function ReceiptDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const fileInputRef = useRef(null);

  const receipt = useSelector((state) => {
    if (state.salesFinance.selectedReceipt?.id === id) return state.salesFinance.selectedReceipt;
    return state.salesFinance.receipts.find((r) => r.id === id) || null;
  });
  const loading = useSelector((state) => state.salesFinance.loading);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const accounts = useSelector((state) => state.accounting.accounts);

  const [dialog, setDialog] = useState(null); // 'submit' | 'approve' | 'reject' | 'cancel' | { type: 'deallocate', settlementId }
  const [allocModal, setAllocModal] = useState(false);
  const [allocInvoiceId, setAllocInvoiceId] = useState('');
  const [allocAmountPaise, setAllocAmountPaise] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (id) dispatch(fetchReceiptByIdThunk(id));
  }, [dispatch, id]);

  useEffect(() => {
    if (receipt?.customerId) {
      dispatch(fetchSalesInvoicesThunk({ customerId: receipt.customerId, status: 'APPROVED', pageSize: 100 }));
    }
  }, [dispatch, receipt?.customerId]);

  const customer = receipt?.customer || (receipt ? customersMap[receipt.customerId] : null);

  const accountsMap = useMemo(() => {
    const m = {};
    accounts.forEach((a) => (m[a.id] = a));
    return m;
  }, [accounts]);

  const openCustomerInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => i.customerId === receipt?.customerId && i.rawStatus === 'APPROVED' && (i.balancePaise ?? 0) > 0
      ),
    [invoices, receipt?.customerId]
  );

  const journalLines = useMemo(() => {
    if (receipt?.journalEntry?.lines?.length) {
      return receipt.journalEntry.lines.map((l) => ({
        accountId: l.accountId,
        accountName: l.account?.name || l.accountCode || 'Account',
        partyName: l.party?.name || customer?.name,
        debitPaise: toPaise(l.debit),
        creditPaise: toPaise(l.credit),
      }));
    }
    return buildReceiptJournal(receipt, customer?.name, accountsMap);
  }, [receipt, customer, accountsMap]);

  if (loading && !receipt) {
    return <div className="p-8 text-center text-xs text-muted">Loading receipt voucher...</div>;
  }

  if (!receipt) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Receipt not found.</p>
        <Button className="mt-3" onClick={() => navigate('/receipts')}>Back to Receipts</Button>
      </div>
    );
  }

  const rawStatus = receipt.rawStatus || 'DRAFT';
  const canSubmit = canAny(['receipts.submit', 'receipts.create']) && (rawStatus === 'DRAFT' || rawStatus === 'REJECTED');
  const canApprove = can('receipts.approve') && rawStatus === 'PENDING_APPROVAL';
  const canCancel = can('receipts.cancel') && rawStatus !== 'CANCELLED';
  const canAllocate = can('receipts.allocate') && rawStatus === 'APPROVED' && (receipt.unallocatedPaise ?? 0) > 0;
  const canUploadProof = canAny(['receipts.attachments.upload', 'receipts.screenshots', 'receipts.create']);
  const canViewProof = canAny(['receipts.attachments.view', 'receipts.screenshots']);

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={receipt.receiptNumber || 'Draft Receipt'}
          subtitle={`Customer: ${customer?.name || receipt.customerId} • Date: ${formatDate(receipt.date)}`}
          badge={
            <div className="flex items-center gap-1.5">
              <Badge status={receipt.status} />
              <Badge status={receipt.reconciled ? 'Matched' : 'Not reconciled'}>
                {receipt.reconciled ? 'Bank Reconciled' : 'Not reconciled'}
              </Badge>
            </div>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/receipts')}>Back</Button>
              {canSubmit && (
                <Button size="sm" icon={LuSend} loading={busy} onClick={() => setDialog('submit')}>Submit</Button>
              )}
              {canApprove && (
                <>
                  <Button size="sm" icon={LuCircleCheck} loading={busy} onClick={() => setDialog('approve')}>Approve</Button>
                  <Button size="sm" variant="danger" icon={LuCircleX} onClick={() => setDialog('reject')}>Reject</Button>
                </>
              )}
              {canAllocate && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={LuLink}
                  onClick={() => {
                    const first = openCustomerInvoices[0];
                    setAllocInvoiceId(first?.id || '');
                    setAllocAmountPaise(
                      first ? Math.min(receipt.unallocatedPaise, first.balancePaise ?? receipt.unallocatedPaise) : receipt.unallocatedPaise
                    );
                    setAllocModal(true);
                  }}
                >
                  Allocate ({formatINR(receipt.unallocatedPaise)})
                </Button>
              )}
              {can('bank.view') && !receipt.reconciled && rawStatus === 'APPROVED' && (
                <Button variant="outline" size="sm" icon={LuLandmark} onClick={() => navigate('/bank/statements')}>
                  Reconcile in Bank
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={LuDownload}
                onClick={async () => {
                  try {
                    const { blob, filename } = await insightService.downloadReceiptPdf(
                      receipt.id,
                      `${receipt.receiptNumber || 'receipt'}.pdf`
                    );
                    triggerBlobDownload(blob, filename);
                  } catch (err) {
                    dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to download voucher PDF.' }));
                  }
                }}
              >
                Voucher PDF
              </Button>
              {canCancel && (
                <Button variant="danger" size="sm" icon={LuBan} onClick={() => setDialog('cancel')}>
                  Cancel
                </Button>
              )}
            </div>
          }
        />
      </div>

      <PrintLayout documentTitle="Payment Receipt Voucher" voucherNumber={receipt.receiptNumber || 'DRAFT'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <p className="text-muted">Received With Thanks From</p>
            <p className="text-sm font-bold text-main">{customer?.name}</p>
            <p className="text-muted">{customer?.billingAddress || ''}</p>
            <p className="mt-2">
              Allocated: <strong>{formatINR(receipt.allocatedPaise)}</strong> • Unallocated Advance:{' '}
              <strong>{formatINR(receipt.unallocatedPaise)}</strong>
            </p>
          </div>
          <div className="space-y-1.5 sm:text-right">
            <p className="text-muted">Receipt Date: <strong className="text-main">{formatDate(receipt.date)}</strong></p>
            <p className="text-muted">Mode: <strong className="text-main">{receipt.mode}</strong></p>
            <p className="text-muted">Receiving Account: <strong className="text-main">{receipt.receivingBank}</strong></p>
            {receipt.utr && <p className="tabular-nums-slashed text-muted">UTR: <strong className="text-main">{receipt.utr}</strong></p>}
            {receipt.rrn && <p className="tabular-nums-slashed text-muted">RRN: <strong className="text-main">{receipt.rrn}</strong></p>}
            {receipt.transactionId && <p className="tabular-nums-slashed text-muted">Txn ID: <strong className="text-main">{receipt.transactionId}</strong></p>}
            <p className="text-lg font-bold text-accent pt-2 tabular-nums-slashed">Amount: {formatINR(receipt.amountPaise)}</p>
          </div>
        </div>
        {receipt.remarks && <p className="mt-4 border-t border-border pt-3 text-xs text-muted">Remarks: {receipt.remarks}</p>}
      </PrintLayout>

      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card title="Invoice Allocations" subtitle="Active invoice settlements from this receipt">
            {(receipt.allocations || []).length === 0 ? (
              <p className="text-xs text-muted">
                No active invoice allocations. {receipt.unallocatedPaise > 0 ? 'Use Allocate above to apply advance credit to an invoice.' : ''}
              </p>
            ) : (
              <div className="space-y-2">
                {receipt.allocations.map((a) => (
                  <div key={a.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                    <div>
                      <span
                        className="font-bold text-accent hover:underline cursor-pointer"
                        onClick={() => a.targetId && navigate(`/sales/invoices/${a.targetId}`)}
                      >
                        {a.targetNumber || a.targetId}
                      </span>
                      <span className="text-muted ml-2">Settled: {formatDate(a.settledAt)} • Status: {a.status}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums-slashed">{formatINR(toPaise(a.amount))}</span>
                      {can('receipts.allocate') && a.status === 'ACTIVE' && (
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuUnlink}
                          onClick={() => setDialog({ type: 'deallocate', settlementId: a.id })}
                          title="Deallocate"
                        >
                          Deallocate
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Supporting Payment Screenshots"
            subtitle="Supporting evidence only — not treated as bank-verified until matched in Bank Reconciliation"
            action={
              <div className="flex items-center gap-2">
                <Badge status={receipt.reconciled ? 'Matched' : 'Not reconciled'}>
                  {receipt.reconciled ? 'Bank Reconciled' : 'Not reconciled'}
                </Badge>
                {canUploadProof && (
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
                        await dispatch(uploadReceiptAttachmentThunk({ receiptId: receipt.id, file })).unwrap();
                      }}
                    />
                    <Button size="xs" variant="outline" icon={LuUpload} onClick={() => fileInputRef.current?.click()}>
                      Add Screenshot
                    </Button>
                  </>
                )}
              </div>
            }
          >
            {canViewProof ? (
              <AttachmentViewer
                attachments={receipt.attachments || receipt.screenshots || []}
                emptyText="No payment screenshots attached."
                customGetUrl={(att) => salesFinanceService.getReceiptAttachmentUrl(receipt.id, att.id)}
                onDelete={
                  canUploadProof
                    ? (att) => dispatch(deleteReceiptAttachmentThunk({ receiptId: receipt.id, attId: att.id }))
                    : undefined
                }
              />
            ) : (
              <p className="text-xs text-muted">You do not have permission to view payment screenshots.</p>
            )}
          </Card>

          <JournalEntryPreview entries={journalLines} />
        </div>

        <Card title="Approval & Audit Trail">
          <ApprovalTimeline record={receipt} />
        </Card>
      </div>

      {/* Allocate Receipt Modal */}
      <Modal open={allocModal} onClose={() => setAllocModal(false)} title="Allocate Unallocated Receipt Balance" size="md">
        <div className="space-y-3 text-xs">
          <p className="text-muted">
            Available unallocated balance: <strong className="text-main">{formatINR(receipt.unallocatedPaise)}</strong>
          </p>
          <Select
            label="Customer Open Invoice"
            required
            value={allocInvoiceId}
            onChange={(e) => {
              const iid = e.target.value;
              setAllocInvoiceId(iid);
              const inv = openCustomerInvoices.find((i) => i.id === iid);
              if (inv) setAllocAmountPaise(Math.min(receipt.unallocatedPaise, inv.balancePaise ?? receipt.unallocatedPaise));
            }}
            options={openCustomerInvoices.map((i) => ({
              value: i.id,
              label: `${i.invoiceNumber} — Balance ${formatINR(i.balancePaise)}`,
            }))}
          />
          <MoneyInput label="Allocate Amount" required valuePaise={allocAmountPaise} onChangePaise={setAllocAmountPaise} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAllocModal(false)}>Cancel</Button>
            <Button
              loading={busy}
              disabled={!allocInvoiceId || !(allocAmountPaise > 0)}
              onClick={async () => {
                setBusy(true);
                try {
                  await dispatch(
                    allocateReceiptThunk({
                      id: receipt.id,
                      allocations: [{ invoiceId: allocInvoiceId, amount: (allocAmountPaise / 100).toFixed(2) }],
                    })
                  ).unwrap();
                  setAllocModal(false);
                } catch (err) {
                  dispatch(pushToast({ type: 'error', title: 'Allocation Failed', message: err?.message }));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Allocate
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        onConfirm={async (text) => {
          setBusy(true);
          try {
            if (dialog === 'submit') await dispatch(submitReceiptThunk({ id: receipt.id, comment: text || undefined })).unwrap();
            else if (dialog === 'approve') await dispatch(approveReceiptThunk({ id: receipt.id, comment: text || undefined })).unwrap();
            else if (dialog === 'reject') await dispatch(rejectReceiptThunk({ id: receipt.id, comment: text })).unwrap();
            else if (dialog === 'cancel') await dispatch(cancelReceiptThunk({ id: receipt.id, reason: text })).unwrap();
            else if (dialog?.type === 'deallocate') {
              await dispatch(deallocateReceiptThunk({ id: receipt.id, settlementId: dialog.settlementId, reason: text })).unwrap();
            }
            setDialog(null);
          } catch (err) {
            dispatch(pushToast({ type: 'error', title: 'Action failed', message: err?.message }));
          } finally {
            setBusy(false);
          }
        }}
        title={
          dialog === 'submit' ? 'Submit Receipt' :
          dialog === 'approve' ? 'Approve Receipt' :
          dialog === 'reject' ? 'Reject Receipt' :
          dialog === 'cancel' ? 'Cancel Receipt' :
          'Deallocate Invoice Settlement'
        }
        message={`Proceed on ${receipt.receiptNumber || 'this receipt'}?`}
        confirmLabel="Confirm"
        confirmVariant={dialog === 'cancel' || dialog === 'reject' || dialog?.type === 'deallocate' ? 'danger' : 'primary'}
        requireReason={dialog === 'reject' || dialog === 'cancel' || dialog?.type === 'deallocate'}
      />
    </div>
  );
}
