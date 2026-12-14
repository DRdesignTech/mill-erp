import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuShare2, LuMail, LuReceipt, LuBan, LuPencil } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { selectInvoiceBalances } from '@/store/selectors/erpSelectors';
import { cancelInvoiceThunk } from '@/store/thunks/salesFinanceThunks';
import { buildInvoiceJournal } from '@/utils/accounting';
import { formatINR, formatDate } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import PrintLayout from '@/components/shared/PrintLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const invoice = useSelector((state) => state.salesFinance.invoices.find((i) => i.id === id));
  const customersMap = useSelector(customersSelectors.selectEntities);
  const invBalances = useSelector(selectInvoiceBalances);
  const linkedReceipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.invoiceId === id));
  const [cancelOpen, setCancelOpen] = useState(false);

  const customer = invoice ? customersMap[invoice.customerId] : null;
  const bal = invoice ? invBalances[invoice.id] || { receivedPaise: 0, balancePaise: invoice.grandTotalPaise } : { receivedPaise: 0, balancePaise: 0 };
  const journalLines = useMemo(() => buildInvoiceJournal(invoice, customer?.name), [invoice, customer]);

  if (!invoice) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Invoice not found.</p>
        <Button className="mt-3" onClick={() => navigate('/sales/invoices')}>Back to Invoices</Button>
      </div>
    );
  }

  const shareText = encodeURIComponent(
    `Tax Invoice ${invoice.invoiceNumber} from Julfkar Rice & Pulses Mill\nDate: ${formatDate(invoice.date)}\nAmount: ${formatINR(invoice.grandTotalPaise)}\nBalance Due: ${formatINR(bal.balancePaise)}`
  );

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={invoice.invoiceNumber}
          subtitle={`Customer: ${customer?.name || invoice.customerId} • Date: ${formatDate(invoice.date)}`}
          badge={<Badge status={bal.isOverdue ? 'Overdue' : invoice.status} />}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/sales/invoices')}>Back</Button>
              {can('sales.edit') && invoice.status === 'Draft' && (
                <Button variant="outline" size="sm" icon={LuPencil} onClick={() => navigate(`/sales/invoices/${invoice.id}/edit`)}>Edit</Button>
              )}
              {can('receipts.create') && invoice.status !== 'Draft' && invoice.status !== 'Cancelled' && bal.balancePaise > 0 && (
                <Button size="sm" icon={LuReceipt} onClick={() => navigate(`/receipts/new?customerId=${invoice.customerId}&invoiceId=${invoice.id}`)}>
                  Record Receipt
                </Button>
              )}
              <a
                href={`https://wa.me/?text=${shareText}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-main hover:bg-surface-alt"
              >
                <LuShare2 className="h-3.5 w-3.5" /> WhatsApp (Text)
              </a>
              <a
                href={`mailto:${customer?.email || ''}?subject=${encodeURIComponent(`Invoice ${invoice.invoiceNumber}`)}&body=${shareText}`}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-main hover:bg-surface-alt"
              >
                <LuMail className="h-3.5 w-3.5" /> Email
              </a>
              {can('sales.cancel') && invoice.status !== 'Cancelled' && (
                <Button variant="danger" size="sm" icon={LuBan} onClick={() => setCancelOpen(true)}>Cancel</Button>
              )}
            </div>
          }
        />
      </div>

      <PrintLayout documentTitle="Tax Invoice" voucherNumber={invoice.invoiceNumber}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5 text-xs">
          <div className="rounded border border-border/70 p-3">
            <p className="text-[11px] font-bold uppercase text-muted">Billed To</p>
            <p className="text-sm font-bold text-main mt-0.5">{customer?.name}</p>
            <p className="text-muted mt-0.5">{invoice.billingAddress}</p>
            <p className="mt-1 tabular-nums-slashed">GSTIN: <strong>{invoice.gstin || 'Unregistered'}</strong></p>
          </div>
          <div className="rounded border border-border/70 p-3">
            <p className="text-[11px] font-bold uppercase text-muted">Invoice &amp; Payment Metadata</p>
            <p className="mt-0.5">Invoice Date: <strong>{formatDate(invoice.date)}</strong> • Due: <strong>{formatDate(invoice.dueDate)}</strong></p>
            <p className="mt-0.5">Mode: <strong>{invoice.paymentInfo?.mode || '—'}</strong></p>
            {invoice.paymentInfo?.utr && <p className="tabular-nums-slashed">UTR: <strong>{invoice.paymentInfo.utr}</strong></p>}
            {invoice.paymentInfo?.rrn && <p className="tabular-nums-slashed">RRN: <strong>{invoice.paymentInfo.rrn}</strong></p>}
          </div>
        </div>

        <table className="w-full text-xs border-collapse border border-border mb-4">
          <thead className="bg-surface-alt">
            <tr>
              <th className="border border-border p-2 text-left">Item / Variety</th>
              <th className="border border-border p-2 text-left">HSN</th>
              <th className="border border-border p-2 text-right">Qty</th>
              <th className="border border-border p-2 text-right">Rate</th>
              <th className="border border-border p-2 text-right">Taxable</th>
              <th className="border border-border p-2 text-right">GST %</th>
              <th className="border border-border p-2 text-right">Line Total</th>
            </tr>
          </thead>
          <tbody>
            {(invoice.lines || []).map((l) => (
              <tr key={l.id}>
                <td className="border border-border p-2 font-medium">{l.productName}</td>
                <td className="border border-border p-2 tabular-nums-slashed">{l.hsn}</td>
                <td className="border border-border p-2 text-right tabular-nums-slashed">{l.quantity} {l.unit}</td>
                <td className="border border-border p-2 text-right tabular-nums-slashed">{formatINR(l.ratePaise)}</td>
                <td className="border border-border p-2 text-right tabular-nums-slashed">{formatINR(l.taxablePaise)}</td>
                <td className="border border-border p-2 text-right tabular-nums-slashed">{l.gstRate}%</td>
                <td className="border border-border p-2 text-right font-bold tabular-nums-slashed">{formatINR(l.lineTotalPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end">
          <dl className="w-full sm:w-72 space-y-1.5 text-xs">
            <div className="flex justify-between"><dt className="text-muted">Taxable Amount</dt><dd className="tabular-nums-slashed">{formatINR(invoice.taxableTotalPaise)}</dd></div>
            {invoice.isIntraState ? (
              <>
                <div className="flex justify-between"><dt className="text-muted">CGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.cgstPaise)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">SGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.sgstPaise)}</dd></div>
              </>
            ) : (
              <div className="flex justify-between"><dt className="text-muted">IGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.igstPaise)}</dd></div>
            )}
            <div className="flex justify-between"><dt className="text-muted">Transport &amp; Loading</dt><dd className="tabular-nums-slashed">{formatINR((invoice.transportChargesPaise || 0) + (invoice.loadingChargesPaise || 0))}</dd></div>
            <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold"><dt>Grand Total</dt><dd className="tabular-nums-slashed">{formatINR(invoice.grandTotalPaise)}</dd></div>
            <div className="flex justify-between text-success"><dt>Amount Received</dt><dd className="tabular-nums-slashed">{formatINR(bal.receivedPaise)}</dd></div>
            <div className="flex justify-between font-bold text-accent"><dt>Balance Due</dt><dd className="tabular-nums-slashed">{formatINR(bal.balancePaise)}</dd></div>
          </dl>
        </div>
      </PrintLayout>

      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <JournalEntryPreview entries={journalLines} />
          <Card title="Receipts Against This Invoice" subtitle={`${linkedReceipts.length} receipt(s)`}>
            {linkedReceipts.length === 0 ? (
              <p className="text-xs text-muted">No receipts recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {linkedReceipts.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => navigate(`/receipts/${r.id}`)}
                    className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs hover:bg-surface-alt cursor-pointer"
                  >
                    <div>
                      <span className="font-bold">{r.receiptNumber}</span>
                      <span className="text-muted ml-2">{formatDate(r.date)} • {r.mode}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums-slashed">{formatINR(r.amountPaise)}</span>
                      <Badge status={r.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        <Card title="Audit Trail">
          <ApprovalTimeline record={invoice} />
        </Card>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={async (reason) => {
          await dispatch(cancelInvoiceThunk({ id: invoice.id, reason })).unwrap();
          setCancelOpen(false);
        }}
        title="Cancel Sales Invoice"
        message={`Cancel ${invoice.invoiceNumber}? Stock dispatch and Customer Ledger impact will be reversed.`}
        confirmLabel="Cancel Invoice"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
