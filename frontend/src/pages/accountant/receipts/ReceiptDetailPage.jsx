import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuCircleCheck, LuBan, LuLandmark } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { approveReceiptThunk, cancelReceiptThunk } from '@/store/thunks/salesFinanceThunks';
import { buildReceiptJournal } from '@/utils/accounting';
import { formatINR, formatDate } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import PrintLayout from '@/components/shared/PrintLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function ReceiptDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const receipt = useSelector((state) => state.salesFinance.receipts.find((r) => r.id === id));
  const customersMap = useSelector(customersSelectors.selectEntities);
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const accounts = useSelector((state) => state.accounting.accounts);
  const [cancelOpen, setCancelOpen] = useState(false);

  const customer = receipt ? customersMap[receipt.customerId] : null;
  const invoice = receipt?.invoiceId ? invoices.find((i) => i.id === receipt.invoiceId) : null;

  const accountsMap = useMemo(() => {
    const m = {};
    accounts.forEach((a) => (m[a.id] = a));
    return m;
  }, [accounts]);

  const journalLines = useMemo(() => buildReceiptJournal(receipt, customer?.name, accountsMap), [receipt, customer, accountsMap]);

  if (!receipt) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Receipt not found.</p>
        <Button className="mt-3" onClick={() => navigate('/receipts')}>Back to Receipts</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={receipt.receiptNumber}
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
              {can('receipts.approve') && receipt.status === 'Pending Approval' && (
                <Button size="sm" icon={LuCircleCheck} onClick={() => dispatch(approveReceiptThunk(receipt.id))}>
                  Approve Receipt
                </Button>
              )}
              {can('bank.view') && !receipt.reconciled && receipt.status === 'Approved' && (
                <Button variant="outline" size="sm" icon={LuLandmark} onClick={() => navigate('/bank/statements')}>
                  Reconcile in Bank
                </Button>
              )}
              {can('receipts.cancel') && receipt.status !== 'Cancelled' && (
                <Button variant="danger" size="sm" icon={LuBan} onClick={() => setCancelOpen(true)}>
                  Cancel
                </Button>
              )}
            </div>
          }
        />
      </div>

      <PrintLayout documentTitle="Payment Receipt Voucher" voucherNumber={receipt.receiptNumber}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <p className="text-muted">Received With Thanks From</p>
            <p className="text-sm font-bold text-main">{customer?.name}</p>
            <p className="text-muted">{customer?.billingAddress}</p>
            <p className="mt-2">Against Invoice: <strong>{invoice?.invoiceNumber || 'On Account / Opening Balance'}</strong></p>
          </div>
          <div className="space-y-1.5 sm:text-right">
            <p className="text-muted">Receipt Date: <strong className="text-main">{formatDate(receipt.date)}</strong></p>
            <p className="text-muted">Mode: <strong className="text-main">{receipt.mode}</strong></p>
            <p className="text-muted">Receiving Account: <strong className="text-main">{receipt.receivingBank}</strong></p>
            {receipt.utr && <p className="tabular-nums-slashed text-muted">UTR: <strong className="text-main">{receipt.utr}</strong></p>}
            {receipt.rrn && <p className="tabular-nums-slashed text-muted">RRN: <strong className="text-main">{receipt.rrn}</strong></p>}
            <p className="text-lg font-bold text-accent pt-2 tabular-nums-slashed">Amount: {formatINR(receipt.amountPaise)}</p>
          </div>
        </div>
        {receipt.remarks && <p className="mt-4 border-t border-border pt-3 text-xs text-muted">Remarks: {receipt.remarks}</p>}
      </PrintLayout>

      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card
            title="Supporting Payment Screenshots"
            subtitle="Supporting evidence only — not treated as bank-verified until matched in Bank Reconciliation"
            action={<Badge status={receipt.reconciled ? 'Matched' : 'Not reconciled'}>{receipt.reconciled ? 'Bank Reconciled' : 'Not reconciled'}</Badge>}
          >
            {can('receipts.screenshots') ? (
              <AttachmentViewer attachments={receipt.screenshots || []} emptyText="No payment screenshots attached." />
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

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={async (reason) => {
          await dispatch(cancelReceiptThunk({ id: receipt.id, reason })).unwrap();
          setCancelOpen(false);
        }}
        title="Cancel Receipt Voucher"
        message={`Cancel ${receipt.receiptNumber}? Customer balance and invoice outstanding will be restored.`}
        confirmLabel="Cancel Receipt"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
