import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router';
import { LuSave, LuArrowLeft, LuTriangleAlert, LuInfo, LuSend } from 'react-icons/lu';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { fetchSalesInvoicesThunk, saveReceiptThunk } from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { isNotFutureDate } from '@/utils/validators';
import { validatePaymentDetails } from '@/utils/paymentValidation';
import { formatINR } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import PartySelect from '@/components/shared/PartySelect';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import FileUploader from '@/components/shared/FileUploader';

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

export default function ReceiptFormPage() {
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const invoices = useSelector((state) => state.salesFinance.invoices);
  const receipts = useSelector((state) => state.salesFinance.receipts);

  const preCust = searchParams.get('customerId') || '';
  const preInv = searchParams.get('invoiceId') || '';

  const [customerId, setCustomerId] = useState(preCust);
  const [invoiceId, setInvoiceId] = useState(preInv);
  const [date, setDate] = useState(todayCalendarIso);
  const [amountDraftPaise, setAmountDraftPaise] = useState(null);
  const [payment, setPayment] = useState({
    mode: 'UPI',
    companyBankAccountId: null,
    bankAccountId: '',
    transactionId: '',
    rrn: '',
    utr: '',
    bankUpiDetails: '',
    instrumentNumber: '',
    instrumentDate: '',
    remarks: '',
  });
  const [screenshots, setScreenshots] = useState([]);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    if (customerId && /^[0-9a-f-]{36}$/i.test(customerId)) {
      dispatch(fetchSalesInvoicesThunk({ customerId, status: 'APPROVED', pageSize: 100 }));
    }
  }, [dispatch, customerId]);

  const customerInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => i.customerId === customerId && i.rawStatus === 'APPROVED' && (i.balancePaise ?? 0) > 0
      ),
    [invoices, customerId]
  );

  const amountPaise = useMemo(() => {
    if (amountDraftPaise !== null) return amountDraftPaise;
    if (preInv) {
      const target = invoices.find((i) => i.id === preInv);
      if (target?.balancePaise > 0) return target.balancePaise;
    }
    return 0;
  }, [amountDraftPaise, preInv, invoices]);

  const selectedInvoice = customerInvoices.find((i) => i.id === invoiceId);
  const selectedInvBalance = selectedInvoice?.balancePaise || 0;
  const isAdvanceWarning = invoiceId && selectedInvBalance > 0 && amountPaise > selectedInvBalance;

  const duplicateRefWarning = useMemo(() => {
    const rrn = (payment.rrn || '').trim();
    const utr = (payment.utr || '').trim();
    if (!rrn && !utr) return '';
    const match = receipts.find(
      (r) => r.rawStatus !== 'CANCELLED' && ((rrn && r.rrn === rrn) || (utr && r.utr === utr))
    );
    return match ? `Warning: Reference already exists on ${match.receiptNumber}. Verify before saving.` : '';
  }, [payment.rrn, payment.utr, receipts]);

  const handleSave = async (submitNow, extra = {}) => {
    setFormError('');
    const errs = {};
    if (!customerId) errs.customerId = 'Select a customer';
    if (!date || !isNotFutureDate(date)) errs.date = 'Receipt date cannot be in the future';
    if (!(amountPaise > 0)) errs.amount = 'Amount must be greater than ₹0.00';
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    const payCheck = validatePaymentDetails(payment);
    if (!payCheck.valid) {
      setFormError(payCheck.firstError);
      return;
    }

    const allocatedAmount = invoiceId && selectedInvBalance > 0
      ? Math.min(amountPaise, selectedInvBalance)
      : amountPaise;

    setSaving(true);
    try {
      const saved = await dispatch(
        saveReceiptThunk({
          customerId,
          receiptDate: date,
          receivedAmount: (amountPaise / 100).toFixed(2),
          paymentMode: salesFinanceService.toApiMode(payment.mode),
          companyBankAccountId: payment.mode === 'Cash' ? null : (payment.companyBankAccountId || payment.bankAccountId || null),
          transactionId: payment.transactionId?.trim() || null,
          rrn: payment.rrn?.trim() || null,
          utr: payment.utr?.trim() || null,
          transactionDate: date,
          bankUpiDetails: payment.bankUpiDetails?.trim() || null,
          instrumentNumber: payment.instrumentNumber?.trim() || null,
          instrumentDate: payment.instrumentDate || null,
          remarks: payment.remarks?.trim() || null,
          allocations: invoiceId
            ? [{ invoiceId, amount: (allocatedAmount / 100).toFixed(2) }]
            : undefined,
          submit: submitNow,
          ...extra,
        })
      ).unwrap();

      // Upload attached screenshot files to POST /receipts/:id/attachments
      if (screenshots.length > 0 && saved?.id) {
        let uploadedCount = 0;
        for (const item of screenshots) {
          if (item.rawFile) {
            await salesFinanceService.uploadReceiptAttachment(saved.id, item.rawFile, 'payment_proof').catch(() => {});
            uploadedCount += 1;
          }
        }
        if (uploadedCount > 0) {
          dispatch(pushToast({ type: 'info', title: 'Proofs Uploaded', message: `${uploadedCount} screenshot(s) attached.` }));
        }
      }

      setDirty(false);
      navigate(`/receipts/${saved.id}`);
    } catch (err) {
      if (err?.details?.requiresAcknowledgement && !extra.acknowledgeWarnings) {
        const ok = window.confirm(`${err.details.warnings?.join('\n') || err.message}\n\nContinue saving anyway?`);
        if (ok) return handleSave(submitNow, { ...extra, acknowledgeWarnings: true });
      } else if (err?.code === 'DUPLICATE_PAYMENT_REFERENCE' && !extra.confirmDuplicate) {
        const ok = window.confirm(`${err.message}\n\nConfirm recording with duplicate reference?`);
        if (ok) return handleSave(submitNow, { ...extra, confirmDuplicate: true });
      } else {
        setFormError(err?.message || 'Failed to save receipt');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="New Customer Receipt"
        subtitle="Record incoming payment and attach customer payment screenshots (JPG, JPEG, PNG, PDF)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/receipts')}>Back</Button>
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSave(false)}>
              Save Draft
            </Button>
            <Button icon={LuSend} loading={saving} onClick={() => handleSave(true)}>
              Submit / Post Receipt
            </Button>
          </div>
        }
      />

      {formError && (
        <div className="rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
          {formError}
        </div>
      )}

      <div className="rounded-lg border border-info/30 bg-info-soft px-3.5 py-2.5 text-xs text-info flex items-center gap-2">
        <LuInfo className="h-4 w-4 shrink-0" />
        <span>
          Uploaded screenshots serve as supporting evidence only. The receipt remains marked <strong>Not reconciled</strong> until matched in Bank Reconciliation.
        </span>
      </div>

      {isAdvanceWarning && (
        <div className="rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning flex items-center gap-2">
          <LuTriangleAlert className="h-4 w-4 shrink-0" />
          <span>
            Entered amount ({formatINR(amountPaise)}) exceeds selected invoice balance ({formatINR(selectedInvBalance)}). Extra amount will remain unallocated advance credit.
          </span>
        </div>
      )}

      <Card title="1. Customer, Invoice & Amount">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input label="Receipt Number" disabled value="Auto (RCT/26-27/XXXX)" />
          <PartySelect
            partyType="customer"
            label="Customer"
            required
            value={customerId}
            onChange={(cid) => {
              setCustomerId(cid);
              setInvoiceId('');
              setDirty(true);
            }}
            error={errors.customerId}
          />
          <Select
            label="Allocate to Invoice (Optional)"
            placeholder="Advance / On Account"
            value={invoiceId}
            onChange={(e) => {
              const iid = e.target.value;
              setInvoiceId(iid);
              setDirty(true);
              const inv = customerInvoices.find((i) => i.id === iid);
              if (inv) setAmountDraftPaise(inv.balancePaise ?? inv.grandTotalPaise);
            }}
            options={customerInvoices.map((i) => ({
              value: i.id,
              label: `${i.invoiceNumber} — Bal ${formatINR(i.balancePaise ?? i.grandTotalPaise)}`,
            }))}
          />
          <Input
            label="Receipt Date"
            required
            type="date"
            max={todayCalendarIso()}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setDirty(true);
            }}
            error={errors.date}
          />
        </div>
        <div className="mt-3 max-w-xs">
          <MoneyInput
            label="Received Amount"
            required
            valuePaise={amountPaise}
            onChangePaise={(p) => {
              setAmountDraftPaise(p);
              setDirty(true);
            }}
            error={errors.amount}
          />
        </div>
      </Card>

      <Card title="2. Payment Mode & Transaction Reference">
        <PaymentDetailsForm
          value={payment}
          onChange={(v) => {
            setPayment(v);
            setDirty(true);
          }}
          duplicateWarning={duplicateRefWarning}
        />
      </Card>

      <Card title="3. Payment Screenshot Attachments" subtitle="Attach one or multiple customer UPI / NEFT / RTGS screenshots">
        <FileUploader
          multiple
          uploadToServer={false}
          accept=".jpg,.jpeg,.png,.pdf"
          allowedExtensions={['jpg', 'jpeg', 'png', 'pdf']}
          files={screenshots}
          onChange={(files) => {
            setScreenshots(files);
            setDirty(true);
          }}
        />
      </Card>
    </div>
  );
}
