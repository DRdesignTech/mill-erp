import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router';
import { LuSave, LuArrowLeft, LuTriangleAlert, LuInfo } from 'react-icons/lu';
import { saveReceiptThunk } from '@/store/slices/salesFinanceSlice';
import { selectInvoiceBalances } from '@/store/selectors/erpSelectors';
import { addActivityLog, pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { isNotFutureDate } from '@/utils/validators';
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

export default function ReceiptFormPage() {
  const [searchParams] = useSearchParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const invoices = useSelector((state) => state.salesFinance.invoices);
  const receipts = useSelector((state) => state.salesFinance.receipts);
  const invBalances = useSelector(selectInvoiceBalances);
  const banks = useSelector((state) => state.admin?.companySettings?.banks || []);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const preCust = searchParams.get('customerId') || '';
  const preInv = searchParams.get('invoiceId') || '';

  const [customerId, setCustomerId] = useState(preCust);
  const [invoiceId, setInvoiceId] = useState(preInv);
  const [date, setDate] = useState(TODAY_ISO);
  const [amountPaise, setAmountPaise] = useState(() => (preInv ? invBalances[preInv]?.balancePaise || 0 : 0));
  const [payment, setPayment] = useState({
    mode: 'UPI',
    bankAccountId: 'acc-bank-hdfc',
    transactionId: '',
    rrn: '',
    utr: '',
    bankUpiDetails: '',
    remarks: '',
  });
  const [screenshots, setScreenshots] = useState([]);
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  const customerInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => i.customerId === customerId && i.status !== 'Draft' && i.status !== 'Cancelled'
      ),
    [invoices, customerId]
  );

  const selectedInvBalance = invoiceId ? invBalances[invoiceId]?.balancePaise || 0 : 0;
  const isAdvanceWarning = invoiceId && amountPaise > selectedInvBalance;

  const duplicateRefWarning = useMemo(() => {
    const rrn = (payment.rrn || '').trim();
    const utr = (payment.utr || '').trim();
    if (!rrn && !utr) return '';
    const match = receipts.find(
      (r) =>
        r.status !== 'Cancelled' &&
        ((rrn && r.rrn === rrn) || (utr && r.utr === utr))
    );
    return match ? `Warning: Reference already exists on ${match.receiptNumber}. Verify before saving.` : '';
  }, [payment.rrn, payment.utr, receipts]);

  const handleSave = async (targetStatus) => {
    const errs = {};
    if (!customerId) errs.customerId = 'Select a customer';
    if (!isNotFutureDate(date)) errs.date = 'Receipt date cannot be in the future';
    if (!(amountPaise > 0)) errs.amount = 'Amount must be greater than ₹0.00';
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const bankObj = banks.find((b) => b.id === payment.bankAccountId);
      const receivingBank = payment.mode === 'Cash' ? 'Cash Counter' : bankObj ? `${bankObj.bankName} ..${bankObj.accountNumber.slice(-4)}` : 'HDFC Bank ..9104';

      const saved = await dispatch(
        saveReceiptThunk({
          date,
          customerId,
          invoiceId: invoiceId || null,
          amountPaise,
          mode: payment.mode,
          transactionId: payment.transactionId || '',
          rrn: String(payment.rrn || '').trim(),
          utr: String(payment.utr || '').trim(),
          bankAccountId: payment.bankAccountId,
          receivingBank,
          remarks: payment.remarks || '',
          screenshots,
          reconciled: false,
          status: targetStatus,
          createdBy: currentUser?.id,
          createdAt: new Date().toISOString(),
          approvedBy: targetStatus === 'Approved' ? currentUser?.id : null,
          approvedAt: targetStatus === 'Approved' ? new Date().toISOString() : null,
        })
      ).unwrap();

      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Receipt',
          action: targetStatus === 'Approved' ? 'Approved' : 'Created',
          details: `Recorded ${saved.receiptNumber} (${formatINR(amountPaise)}) with ${screenshots.length} screenshot(s)`,
        })
      );
      setDirty(false);
      dispatch(pushToast({ type: 'success', message: `${saved.receiptNumber} saved. Customer balance updated.` }));
      navigate(`/receipts/${saved.id}`);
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
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSave('Pending Approval')}>
              Save Pending
            </Button>
            <Button icon={LuSave} loading={saving} onClick={() => handleSave('Approved')}>
              Approve &amp; Generate Receipt
            </Button>
          </div>
        }
      />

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
            Entered amount ({formatINR(amountPaise)}) exceeds selected invoice balance ({formatINR(selectedInvBalance)}). Extra amount will be recorded as advance credit.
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
            label="Invoice Reference"
            placeholder="Advance / On Account"
            value={invoiceId}
            onChange={(e) => {
              const iid = e.target.value;
              setInvoiceId(iid);
              setDirty(true);
              if (iid && invBalances[iid]) setAmountPaise(invBalances[iid].balancePaise);
            }}
            options={customerInvoices.map((i) => ({
              value: i.id,
              label: `${i.invoiceNumber} — Bal ${formatINR(invBalances[i.id]?.balancePaise ?? i.grandTotalPaise)}`,
            }))}
          />
          <Input
            label="Receipt Date"
            required
            type="date"
            max={TODAY_ISO}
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
              setAmountPaise(p);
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
