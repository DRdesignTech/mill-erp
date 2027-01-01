import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import {
  LuArrowLeft,
  LuShare2,
  LuMail,
  LuReceipt,
  LuBan,
  LuPencil,
  LuSend,
  LuCircleCheck,
  LuCircleX,
  LuCornerDownLeft,
  // LuCopy,
  LuDownload,
  LuUpload,
  LuTrash2,
  LuLink,
} from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import {
  fetchSalesInvoiceByIdThunk,
  submitSalesInvoiceThunk,
  approveSalesInvoiceThunk,
  rejectSalesInvoiceThunk,
  returnSalesInvoiceThunk,
  cancelInvoiceThunk,
  // cloneSalesInvoiceThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { triggerBlobDownload, resolveApiHostUrl } from '@/services/apiClient';
import { pushToast } from '@/store/actions';
import { buildInvoiceJournal } from '@/utils/accounting';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { validatePaymentDetails } from '@/utils/paymentValidation';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import PrintLayout from '@/components/shared/PrintLayout';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const fileInputRef = useRef(null);

  const invoice = useSelector((state) => {
    if (state.salesFinance.selectedInvoice?.id === id) return state.salesFinance.selectedInvoice;
    return state.salesFinance.invoices.find((i) => i.id === id) || null;
  });
  const loading = useSelector((state) => state.salesFinance.loading);
  const customersMap = useSelector(customersSelectors.selectEntities);

  const [linkedReceipts, setLinkedReceipts] = useState([]);
  const [receiptAttachments, setReceiptAttachments] = useState([]);
  const [dialog, setDialog] = useState(null); // 'submit' | 'approve' | 'reject' | 'return' | 'cancel' | 'override'
  const [payModal, setPayModal] = useState(false);
  const [payAmountPaise, setPayAmountPaise] = useState(0);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payDetails, setPayDetails] = useState({ mode: 'UPI', transactionId: '', rrn: '', utr: '', bankUpiDetails: '', remarks: '' });
  const [payFiles, setPayFiles] = useState([]);
  const [shareModal, setShareModal] = useState(false);
  const [latestShareUrl, setLatestShareUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState(null); // 'pdf' | 'whatsapp' | 'email' | null

  const reloadPayments = () => {
    if (!id) return;
    salesFinanceService.listInvoicePayments(id).then(async (list) => {
      const rows = Array.isArray(list)
        ? list
        : Array.isArray(list?.settlements)
          ? list.settlements
          : [];
      setLinkedReceipts(rows);

      const uniqueReceiptIds = Array.from(
        new Set(rows.map((s) => s.receipt?.id || s.sourceId).filter(Boolean))
      );
      if (uniqueReceiptIds.length === 0) {
        setReceiptAttachments([]);
        return;
      }
      const collected = [];
      await Promise.all(
        uniqueReceiptIds.map(async (rid) => {
          try {
            const rcpt = await salesFinanceService.fetchReceiptById(rid);
            const atts = Array.isArray(rcpt?.attachments) ? rcpt.attachments : [];
            atts.forEach((att) => {
              collected.push({
                ...att,
                _receiptId: rid,
                originalName: att.originalName || att.name || 'Payment Proof',
                kind: att.kind || 'payment_screenshot',
              });
            });
          } catch {
            // Skip if user lacks permission or receipt detail unavailable
          }
        })
      );
      setReceiptAttachments(collected);
    }).catch(() => {});
  };

  useEffect(() => {
    if (!id) return;
    dispatch(fetchSalesInvoiceByIdThunk(id));
    reloadPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, id]);

  const customer = invoice?.customer || (invoice ? customersMap[invoice.customerId] : null);
  const receivedPaise = invoice?.receivedPaise ?? 0;
  const balancePaise = invoice?.balancePaise ?? Math.max(0, (invoice?.grandTotalPaise || 0) - receivedPaise);

  const journalLines = useMemo(() => {
    if (invoice?.journalEntry?.lines?.length) {
      return invoice.journalEntry.lines.map((l) => ({
        accountId: l.accountId,
        accountName: l.account?.name || l.accountCode || 'Account',
        partyName: l.party?.name || customer?.name,
        debitPaise: toPaise(l.debit),
        creditPaise: toPaise(l.credit),
      }));
    }
    return buildInvoiceJournal(invoice, customer?.name);
  }, [invoice, customer]);

  if (loading && !invoice) {
    return <div className="p-8 text-center text-xs text-muted">Loading sales invoice...</div>;
  }

  if (!invoice) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Invoice not found.</p>
        <Button className="mt-3" onClick={() => navigate('/sales/invoices')}>Back to Invoices</Button>
      </div>
    );
  }

  const isIntraState = invoice.supplyType ? invoice.supplyType === 'INTRA_STATE' : invoice.isIntraState !== false;
  const rawStatus = invoice.rawStatus || 'DRAFT';
  const canEdit = canAny(['sales.invoice.update', 'sales.edit']) && (rawStatus === 'DRAFT' || rawStatus === 'RETURNED');
  const canSubmit = canAny(['sales.invoice.submit', 'sales.invoice.create', 'sales.create']) && (rawStatus === 'DRAFT' || rawStatus === 'RETURNED');
  const canApprove = can('sales.invoice.approve') && rawStatus === 'PENDING_APPROVAL';
  const canCancel = canAny(['sales.invoice.cancel', 'sales.cancel', 'sales.invoice.update', 'sales.edit']) && rawStatus !== 'CANCELLED';
  const canShare = canAny(['sales.invoice.share', 'sales.invoice.view.all', 'sales.view']) && rawStatus === 'APPROVED';

  const handleDownloadPdf = async (size = 'A4') => {
    setBusyAction('pdf');
    try {
      const { blob, filename } = await salesFinanceService.downloadSalesInvoicePdf(
        invoice.id,
        size,
        `${invoice.invoiceNumber || 'invoice'}-${size}.pdf`
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'PDF Failed', message: err?.message || 'Unable to generate PDF' }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateShare = async () => {
    setBusy(true);
    try {
      const res = await salesFinanceService.createInvoiceShareLink(invoice.id, { expiresInDays: 14 });
      const rawUrl = res?.publicUrl || (res?.token ? `/api/v1/public/invoices/${res.token}` : '');
      const fullUrl = resolveApiHostUrl(rawUrl);
      setLatestShareUrl(fullUrl);
      if (navigator.clipboard && fullUrl) {
        navigator.clipboard.writeText(fullUrl).catch(() => {});
      }
      dispatch(fetchSalesInvoiceByIdThunk(invoice.id));
      dispatch(pushToast({ type: 'success', title: 'Share Link Created', message: 'Public PDF link copied to clipboard.' }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Share Failed', message: err?.message }));
    } finally {
      setBusy(false);
    }
  };

  const handleRecordDirectPayment = async (e, extra = {}) => {
    if (e?.preventDefault) e.preventDefault();
    if (!(payAmountPaise > 0)) return;
    const payCheck = validatePaymentDetails(payDetails);
    if (!payCheck.valid) {
      dispatch(pushToast({ type: 'error', title: 'Invalid Payment Details', message: payCheck.firstError }));
      return;
    }
    setBusy(true);
    try {
      const createdReceipt = await salesFinanceService.recordInvoicePayment(invoice.id, {
        receiptDate: payDate,
        receivedAmount: (payAmountPaise / 100).toFixed(2),
        paymentMode: salesFinanceService.toApiMode(payDetails.mode),
        companyBankAccountId: payDetails.companyBankAccountId || null,
        transactionId: payDetails.transactionId || null,
        rrn: payDetails.rrn || null,
        utr: payDetails.utr || null,
        bankUpiDetails: payDetails.bankUpiDetails || null,
        instrumentNumber: payDetails.instrumentNumber || null,
        instrumentDate: payDetails.instrumentDate || null,
        remarks: payDetails.remarks || `Payment for ${invoice.invoiceNumber}`,
        submit: true,
        ...extra,
      });
      const receiptId = createdReceipt?.id || createdReceipt?.receipt?.id;
      const isCash = String(payDetails.mode || '').toUpperCase() === 'CASH';
      if (!isCash && receiptId && payFiles.length > 0) {
        for (const f of payFiles) {
          try {
            await salesFinanceService.uploadReceiptAttachment(receiptId, f, 'payment_screenshot');
          } catch {
            dispatch(pushToast({ type: 'warning', title: 'Attachment Upload Failed', message: `Could not upload ${f.name}.` }));
          }
        }
      }
      setPayFiles([]);
      setPayModal(false);
      dispatch(fetchSalesInvoiceByIdThunk(invoice.id));
      reloadPayments();
      dispatch(pushToast({ type: 'success', title: 'Receipt Recorded', message: `${formatINR(payAmountPaise)} applied to ${invoice.invoiceNumber}` }));
    } catch (err) {
      if (err?.details?.requiresAcknowledgement && !extra.acknowledgeWarnings) {
        const ok = window.confirm(`${err.details.warnings?.join('\n') || err.message}\n\nContinue anyway?`);
        if (ok) return handleRecordDirectPayment(null, { ...extra, acknowledgeWarnings: true });
      } else if (err?.code === 'DUPLICATE_PAYMENT_REFERENCE' && !extra.confirmDuplicate) {
        const ok = window.confirm(`${err.message}\n\nConfirm recording with duplicate reference?`);
        if (ok) return handleRecordDirectPayment(null, { ...extra, confirmDuplicate: true });
      } else {
        dispatch(pushToast({ type: 'error', title: 'Payment Failed', message: err?.message }));
      }
    } finally {
      setBusy(false);
    }
  };

  const buildShareMessage = (pdfUrl = '') => {
    const linkLine = pdfUrl ? `\nView / Download Invoice PDF: ${pdfUrl}` : '';
    return `Tax Invoice ${invoice.invoiceNumber || ''} from Julfkar Rice & Pulses Mill\nDate: ${formatDate(invoice.date)}\nAmount: ${formatINR(invoice.grandTotalPaise)}\nBalance Due: ${formatINR(balancePaise)}${linkLine}`;
  };

  const handleShareWithPdf = async (channel) => {
    setBusyAction(channel);
    let pdfUrl = latestShareUrl;
    try {
      // 1. Ensure a live public downloadable PDF link exists for approved invoices
      if (canShare && !pdfUrl) {
        try {
          const res = await salesFinanceService.createInvoiceShareLink(invoice.id, { expiresInDays: 14 });
          const rawUrl = res?.publicUrl || (res?.token ? `/api/v1/public/invoices/${res.token}` : '');
          if (rawUrl) {
            pdfUrl = resolveApiHostUrl(rawUrl);
            setLatestShareUrl(pdfUrl);
            navigator.clipboard?.writeText(pdfUrl).catch(() => {});
          }
        } catch {
          // Proceed with local PDF download even if share link API fails
        }
      }

      const encodedText = encodeURIComponent(buildShareMessage(pdfUrl));
      if (channel === 'whatsapp') {
        window.open(`https://wa.me/?text=${encodedText}`, '_blank', 'noopener,noreferrer');
        dispatch(
          pushToast({
            type: 'success',
            title: 'Opening WhatsApp',
            message: pdfUrl
              ? 'Direct invoice PDF download link included in message.'
              : 'Invoice summary ready to send in WhatsApp.',
          })
        );
      } else {
        const subject = encodeURIComponent(`Invoice ${invoice.invoiceNumber || ''}`);
        window.location.href = `mailto:${customer?.email || ''}?subject=${subject}&body=${encodedText}`;
        dispatch(
          pushToast({
            type: 'success',
            title: 'Opening Email',
            message: pdfUrl
              ? 'Direct invoice PDF download link included in email body.'
              : 'Invoice summary ready to send in email.',
          })
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={invoice.invoiceNumber || 'Draft Invoice'}
          subtitle={`Customer: ${customer?.name || invoice.customerId} • Date: ${formatDate(invoice.date)}`}
          badge={<Badge status={invoice.status} />}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/sales/invoices')}>Back</Button>
              {canEdit && (
                <Button variant="outline" size="sm" icon={LuPencil} onClick={() => navigate(`/sales/invoices/${invoice.id}/edit`)}>Edit</Button>
              )}
              {canSubmit && (
                <Button size="sm" icon={LuSend} loading={busy} onClick={() => setDialog('submit')}>Submit</Button>
              )}
              {canApprove && (
                <>
                  <Button size="sm" icon={LuCircleCheck} loading={busy} onClick={() => setDialog('approve')}>Approve</Button>
                  <Button size="sm" variant="outline" icon={LuCornerDownLeft} onClick={() => setDialog('return')}>Return</Button>
                  <Button size="sm" variant="danger" icon={LuCircleX} onClick={() => setDialog('reject')}>Reject</Button>
                </>
              )}
              {/* Clone button hidden from UI
              {canAny(['sales.invoice.create', 'sales.create']) && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={LuCopy}
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const cloned = await dispatch(cloneSalesInvoiceThunk(invoice.id)).unwrap();
                      navigate(`/sales/invoices/${cloned.id}/edit`);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Clone
                </Button>
              )}
              */}
              
              <Button variant="outline" size="sm" icon={LuDownload} loading={busyAction === 'pdf'} onClick={() => handleDownloadPdf('A4')}>PDF (A4)</Button>
              {can('receipts.create') && rawStatus === 'APPROVED' && balancePaise > 0 && (
                <Button
                  size="sm"
                  icon={LuReceipt}
                  onClick={() => {
                    setPayAmountPaise(balancePaise);
                    setPayModal(true);
                  }}
                >
                  Record Payment
                </Button>
              )}
              {canShare && (
                <Button variant="outline" size="sm" icon={LuLink} onClick={() => setShareModal(true)}>Share Link</Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={LuShare2}
                loading={busyAction === 'whatsapp'}
                onClick={() => handleShareWithPdf('whatsapp')}
              >
                WhatsApp
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={LuMail}
                loading={busyAction === 'email'}
                onClick={() => handleShareWithPdf('email')}
              >
                Email
              </Button>
              {canCancel && (
                <Button variant="danger" size="sm" icon={LuBan} onClick={() => setDialog('cancel')}>Cancel</Button>
              )}
            </div>
          }
        />
      </div>

      <PrintLayout documentTitle="Tax Invoice" voucherNumber={invoice.invoiceNumber || 'DRAFT'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5 text-xs">
          <div className="rounded border border-border/70 p-3">
            <p className="text-[11px] font-bold uppercase text-muted">Billed To</p>
            <p className="text-sm font-bold text-main mt-0.5">{customer?.name}</p>
            <p className="text-muted mt-0.5">{invoice.billingAddress}</p>
            <p className="mt-1 tabular-nums-slashed">GSTIN: <strong>{invoice.gstin || 'Unregistered'}</strong> ({isIntraState ? 'Intra-state' : 'Inter-state'})</p>
          </div>
          <div className="rounded border border-border/70 p-3">
            <p className="text-[11px] font-bold uppercase text-muted">Invoice Metadata</p>
            <p className="mt-0.5">Invoice Date: <strong>{formatDate(invoice.date)}</strong> • Due: <strong>{formatDate(invoice.dueDate)}</strong></p>
            <p className="mt-0.5">Dispatch Doc: <strong>{invoice.dispatchDocument?.documentNumber || 'Pending Approval'}</strong></p>
            {invoice.vehicleNumber && <p className="mt-0.5">Vehicle: <strong>{invoice.vehicleNumber}</strong></p>}
            {invoice.remarks && <p className="mt-0.5 text-muted">{invoice.remarks}</p>}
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
            {(() => {
              const activeLines = (invoice.lines || []).filter((l) => !l.isFullyReturned);
              if (activeLines.length === 0) {
                return (
                  <tr>
                    <td colSpan={7} className="border border-border p-4 text-center text-muted">
                      All products on this invoice have been returned. Nothing left to collect.
                    </td>
                  </tr>
                );
              }
              return activeLines.map((l) => {
                const hasPartial = Number(l.returnedQuantity || 0) > 0;
                const effQty = l.effectiveQuantity ?? l.quantity;
                const effTotal = l.effectiveLineTotalPaise ?? l.lineTotalPaise;
                return (
                  <tr key={l.id}>
                    <td className="border border-border p-2 font-medium">
                      {l.productName}
                      {hasPartial && (
                        <span className="ml-1.5 text-[10px] font-semibold text-warning">
                          (Returned {l.returnedQuantity} {l.unit})
                        </span>
                      )}
                    </td>
                    <td className="border border-border p-2 tabular-nums-slashed">{l.hsn}</td>
                    <td className="border border-border p-2 text-right tabular-nums-slashed">{effQty} {l.unit}</td>
                    <td className="border border-border p-2 text-right tabular-nums-slashed">{formatINR(l.ratePaise)}</td>
                    <td className="border border-border p-2 text-right tabular-nums-slashed">{formatINR(l.taxablePaise)}</td>
                    <td className="border border-border p-2 text-right tabular-nums-slashed">{l.gstRate}%</td>
                    <td className="border border-border p-2 text-right font-bold tabular-nums-slashed">{formatINR(effTotal)}</td>
                  </tr>
                );
              });
            })()}
          </tbody>
        </table>

        {(() => {
          const returnedLines = (invoice.lines || []).filter((l) => Number(l.returnedQuantity || 0) > 0);
          if (returnedLines.length === 0) return null;
          return (
            <div className="mb-4 rounded-lg border border-warning/35 bg-warning/5 px-3 py-2.5 text-xs">
              <p className="font-bold text-main mb-1.5">Returned Products (Removed from Payable)</p>
              <div className="space-y-1">
                {returnedLines.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-muted">
                    <span>
                      <span className="font-medium text-main line-through">{l.productName}</span>
                      {' — '}Returned {l.returnedQuantity} {l.unit}
                      {l.returnVouchers?.length > 0 && (
                        <span className="ml-1.5 text-[11px] font-semibold text-accent">
                          [{l.returnVouchers.join(', ')}]
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums-slashed font-semibold text-warning">
                      −{formatINR(l.returnedAmountPaise)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        <div className="flex justify-end">
          <dl className="w-full sm:w-72 space-y-1.5 text-xs">
            <div className="flex justify-between"><dt className="text-muted">Taxable Amount</dt><dd className="tabular-nums-slashed">{formatINR(invoice.taxableTotalPaise)}</dd></div>
            {isIntraState ? (
              <>
                <div className="flex justify-between"><dt className="text-muted">CGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.cgstPaise)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">SGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.sgstPaise)}</dd></div>
              </>
            ) : (
              <div className="flex justify-between"><dt className="text-muted">IGST</dt><dd className="tabular-nums-slashed">{formatINR(invoice.igstPaise)}</dd></div>
            )}
            {(invoice.juteBoriChargesPaise || 0) > 0 && (
              <div className="flex justify-between"><dt className="text-muted">Jute / Bori Charge</dt><dd className="tabular-nums-slashed">{formatINR(invoice.juteBoriChargesPaise)}</dd></div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted">{(invoice.juteBoriChargesPaise || 0) > 0 ? 'Other Charges (Transport/Loading/Misc)' : 'Charges'}</dt>
              <dd className="tabular-nums-slashed">
                {formatINR(Math.max(0, (invoice.chargesTotalPaise || 0) - (invoice.juteBoriChargesPaise || 0)))}
              </dd>
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold"><dt>Grand Total</dt><dd className="tabular-nums-slashed">{formatINR(invoice.grandTotalPaise)}</dd></div>
            {(invoice.returnedAmountPaise || 0) > 0 && (
              <div className="flex justify-between text-warning font-semibold"><dt>Sales Returns</dt><dd className="tabular-nums-slashed">−{formatINR(invoice.returnedAmountPaise)}</dd></div>
            )}
            <div className="flex justify-between text-success"><dt>Amount Received</dt><dd className="tabular-nums-slashed">{formatINR(receivedPaise)}</dd></div>
            <div className="flex justify-between font-bold text-accent"><dt>Balance Due</dt><dd className="tabular-nums-slashed">{formatINR(balancePaise)}</dd></div>
          </dl>
        </div>
      </PrintLayout>

      <div className="no-print grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <JournalEntryPreview entries={journalLines} />
          <Card
            title="Receipts & Settlements Against Invoice"
            subtitle={`${linkedReceipts.length} settlement(s)`}
            action={
              can('receipts.create') && rawStatus === 'APPROVED' && balancePaise > 0 && (
                <Button size="xs" variant="outline" onClick={() => navigate(`/receipts/new?customerId=${invoice.customerId}&invoiceId=${invoice.id}`)}>
                  Full Receipt Form
                </Button>
              )
            }
          >
            {linkedReceipts.length === 0 ? (
              <p className="text-xs text-muted">No receipts allocated yet.</p>
            ) : (
              <div className="space-y-2">
                {linkedReceipts.map((s) => (
                  <div
                    key={s.id || s.receiptId}
                    onClick={() => s.receipt?.id && navigate(`/receipts/${s.receipt.id}`)}
                    className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs hover:bg-surface-alt cursor-pointer"
                  >
                    <div>
                      <span className="font-bold">{s.receipt?.receiptNumber || s.sourceNumber || 'Receipt'}</span>
                      <span className="text-muted ml-2">{formatDate(s.receipt?.receiptDate || s.settledAt)} • {s.receipt?.paymentMode || ''}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums-slashed">{formatINR(toPaise(s.amount || s.allocatedAmount))}</span>
                      <Badge status={s.receipt?.status || 'Approved'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Invoice Supporting Attachments"
            action={
              canEdit && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      await salesFinanceService.uploadInvoiceAttachment(invoice.id, file);
                      dispatch(fetchSalesInvoiceByIdThunk(invoice.id));
                    }}
                  />
                  <Button size="xs" variant="outline" icon={LuUpload} onClick={() => fileInputRef.current?.click()}>
                    Upload File
                  </Button>
                </>
              )
            }
          >
            <AttachmentViewer
              attachments={[...(invoice.attachments || []), ...receiptAttachments]}
              emptyText="No invoice or payment proof attachments uploaded."
              customGetUrl={(att) =>
                att._receiptId
                  ? salesFinanceService.getReceiptAttachmentUrl(att._receiptId, att.id)
                  : salesFinanceService.getInvoiceAttachmentUrl(invoice.id, att.id)
              }
              onDelete={
                canEdit
                  ? async (att) => {
                      if (att._receiptId) {
                        await salesFinanceService.deleteReceiptAttachment(att._receiptId, att.id);
                        reloadPayments();
                      } else {
                        await salesFinanceService.deleteInvoiceAttachment(invoice.id, att.id);
                        dispatch(fetchSalesInvoiceByIdThunk(invoice.id));
                      }
                    }
                  : undefined
              }
            />
          </Card>
        </div>

        <Card title="Audit Trail">
          <ApprovalTimeline record={invoice} />
        </Card>
      </div>

      {/* Record Quick Payment Modal */}
      <Modal open={payModal} onClose={() => setPayModal(false)} title={`Record Payment for ${invoice.invoiceNumber}`} size="lg">
        <form onSubmit={handleRecordDirectPayment} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Receipt Date" required type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            <MoneyInput label="Received Amount" required valuePaise={payAmountPaise} onChangePaise={setPayAmountPaise} />
          </div>
          <PaymentDetailsForm
            value={payDetails}
            onChange={(next) => {
              if (String(next?.mode || '').toUpperCase() === 'CASH') {
                setPayFiles([]);
              }
              setPayDetails(next);
            }}
          />
          {String(payDetails.mode || '').toUpperCase() !== 'CASH' && (
            <div className="space-y-1.5 rounded-xl border border-dashed border-border bg-surface-alt/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-main">Payment Proof Attachment (PDF / Image)</p>
                  <p className="text-[11px] text-muted">Optional — upload payment screenshot, bank receipt, or PDF (JPG, PNG, PDF)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold text-main hover:border-accent hover:text-accent transition-colors">
                  <span>Choose File(s)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) {
                        setPayFiles((prev) => [...prev, ...picked]);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {payFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {payFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs">
                      <span className="truncate font-medium text-main">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10.5px] text-muted">{(f.size / 1024).toFixed(1)} KB</span>
                        <button
                          type="button"
                          onClick={() => setPayFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[11px] font-semibold text-danger hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPayModal(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Record Receipt</Button>
          </div>
        </form>
      </Modal>

      {/* Public Share Links Modal */}
      <Modal open={shareModal} onClose={() => setShareModal(false)} title="Share Invoice PDF Link" size="md">
        <div className="space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <p className="text-muted">Generate a secure downloadable PDF link (valid 14 days).</p>
            <Button size="sm" icon={LuLink} loading={busy} onClick={handleCreateShare}>Generate Link</Button>
          </div>
          {latestShareUrl && (
            <div className="rounded border border-success/40 bg-success-soft p-2.5">
              <p className="font-semibold text-success mb-1">Generated Share Link (Copied):</p>
              <p className="break-all text-main select-all">{latestShareUrl}</p>
            </div>
          )}
          {(invoice.shareLinks || []).length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-border">
              <p className="font-semibold text-main">Active &amp; Past Links</p>
              {invoice.shareLinks.map((lnk) => (
                <div key={lnk.id} className="flex items-center justify-between rounded border border-border px-2.5 py-2">
                  <div>
                    <p className="font-medium">Downloads: {lnk.downloadCount}{lnk.maxDownloads ? ` / ${lnk.maxDownloads}` : ''}</p>
                    <p className="text-muted">Expires: {formatDate(lnk.expiresAt)} {lnk.isRevoked ? '• Revoked' : ''}</p>
                  </div>
                  {!lnk.isRevoked && (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={LuTrash2}
                      onClick={async () => {
                        await salesFinanceService.revokeInvoiceShareLink(invoice.id, lnk.id);
                        dispatch(fetchSalesInvoiceByIdThunk(invoice.id));
                      }}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        onConfirm={async (text) => {
          setBusy(true);
          try {
            if (dialog === 'submit') await dispatch(submitSalesInvoiceThunk({ id: invoice.id, comment: text || undefined })).unwrap();
            else if (dialog === 'override') await dispatch(submitSalesInvoiceThunk({ id: invoice.id, overrideCreditLimit: true, overrideReason: text })).unwrap();
            else if (dialog === 'approve') await dispatch(approveSalesInvoiceThunk({ id: invoice.id, comment: text || undefined })).unwrap();
            else if (dialog === 'reject') await dispatch(rejectSalesInvoiceThunk({ id: invoice.id, comment: text })).unwrap();
            else if (dialog === 'return') await dispatch(returnSalesInvoiceThunk({ id: invoice.id, comment: text })).unwrap();
            else if (dialog === 'cancel') await dispatch(cancelInvoiceThunk({ id: invoice.id, reason: text })).unwrap();
            setDialog(null);
          } catch (err) {
            if (dialog === 'submit' && err?.code === 'CREDIT_LIMIT_EXCEEDED' && can('sales.creditlimit.override')) {
              setDialog('override');
            } else {
              dispatch(pushToast({ type: 'error', title: 'Action failed', message: err?.message }));
            }
          } finally {
            setBusy(false);
          }
        }}
        title={
          dialog === 'submit' ? 'Submit Invoice' :
          dialog === 'override' ? 'Override Customer Credit Limit' :
          dialog === 'approve' ? 'Approve Invoice' :
          dialog === 'reject' ? 'Reject Invoice' :
          dialog === 'return' ? 'Return Invoice for Changes' :
          'Cancel Sales Invoice'
        }
        message={`Proceed on ${invoice.invoiceNumber || 'this invoice'}?`}
        confirmLabel="Confirm"
        confirmVariant={dialog === 'cancel' || dialog === 'reject' ? 'danger' : 'primary'}
        requireReason={dialog === 'reject' || dialog === 'return' || dialog === 'cancel' || dialog === 'override'}
      />
    </div>
  );
}
