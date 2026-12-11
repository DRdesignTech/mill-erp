import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuSend, LuTriangleAlert } from 'react-icons/lu';
import { customersSelectors, productsSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { saveInvoiceThunk } from '@/store/slices/salesFinanceSlice';
import { selectCustomerBalances } from '@/store/selectors/erpSelectors';
import { addActivityLog, pushToast } from '@/store/actions';
import { COMPANY_STATE_CODE, TODAY_ISO } from '@/utils/constants';
import { formatINR } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import PartySelect from '@/components/shared/PartySelect';
import LineItems from '@/components/shared/LineItems';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';

export default function InvoiceFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const existing = useSelector((state) => (id ? state.salesFinance.invoices.find((i) => i.id === id) : null));
  const customersMap = useSelector(customersSelectors.selectEntities);
  const customerBalances = useSelector(selectCustomerBalances);
  const products = useSelector(productsSelectors.selectAll);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [customerId, setCustomerId] = useState(() => (isEdit && existing ? existing.customerId : ''));
  const [date, setDate] = useState(() => (isEdit && existing ? existing.date : TODAY_ISO));
  const [dueDate, setDueDate] = useState(() => (isEdit && existing ? existing.dueDate : '2026-12-19'));
  const [warehouseId, setWarehouseId] = useState(() => (isEdit && existing ? existing.warehouseId || 'wh-2' : 'wh-2'));
  const [billingAddress, setBillingAddress] = useState(() => (isEdit && existing ? existing.billingAddress || '' : ''));
  const [shippingAddress, setShippingAddress] = useState(() => (isEdit && existing ? existing.shippingAddress || '' : ''));
  const [gstin, setGstin] = useState(() => (isEdit && existing ? existing.gstin || '' : ''));
  const [lines, setLines] = useState(() => {
    if (isEdit && existing?.lines) return existing.lines;
    const p = products[7] || products[0];
    const rate = p?.defaultRatePerQuintalPaise || 840000;
    const qty = 5;
    const taxable = rate * qty;
    const gst = Math.round((taxable * (p?.gstRate ?? 5)) / 100);
    const cgst = Math.round(gst / 2);
    return [
      {
        id: 'il-1',
        productId: p?.id || '',
        productName: p?.name || '',
        hsn: p?.hsn || '100630',
        quantity: qty,
        unit: 'Quintal',
        weightKg: qty * 100,
        ratePaise: rate,
        discountPaise: 0,
        taxablePaise: taxable,
        gstRate: p?.gstRate ?? 5,
        cgstPaise: cgst,
        sgstPaise: gst - cgst,
        igstPaise: 0,
        lineTotalPaise: taxable + gst,
      },
    ];
  });
  const [transportChargesPaise, setTransportChargesPaise] = useState(() => (isEdit && existing ? existing.transportChargesPaise || 0 : 0));
  const [loadingChargesPaise, setLoadingChargesPaise] = useState(() => (isEdit && existing ? existing.loadingChargesPaise || 0 : 0));
  const [paymentInfo, setPaymentInfo] = useState(() => (isEdit && existing?.paymentInfo ? existing.paymentInfo : { mode: 'UPI', transactionId: '', rrn: '', utr: '', bankUpiDetails: '', remarks: '' }));
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  const customer = customerId ? customersMap[customerId] : null;
  const isIntraState = !gstin || gstin.slice(0, 2) === COMPANY_STATE_CODE;

  const totals = useMemo(() => {
    const taxableTotalPaise = lines.reduce((s, l) => s + (Number(l.taxablePaise) || 0), 0);
    const rawGst = lines.reduce((s, l) => s + Math.round(((Number(l.taxablePaise) || 0) * (Number(l.gstRate) || 0)) / 100), 0);
    const cgstPaise = isIntraState ? Math.round(rawGst / 2) : 0;
    const sgstPaise = isIntraState ? rawGst - cgstPaise : 0;
    const igstPaise = isIntraState ? 0 : rawGst;
    const grandTotalPaise = taxableTotalPaise + cgstPaise + sgstPaise + igstPaise + transportChargesPaise + loadingChargesPaise;
    return { taxableTotalPaise, cgstPaise, sgstPaise, igstPaise, grandTotalPaise };
  }, [lines, isIntraState, transportChargesPaise, loadingChargesPaise]);

  const currentOutstanding = customer ? customerBalances[customer.id]?.balancePaise || 0 : 0;
  const creditLimitExceeded = customer && customer.creditLimitPaise > 0 && currentOutstanding + totals.grandTotalPaise > customer.creditLimitPaise;

  const handleCustomerSelect = (cid, cObj) => {
    setCustomerId(cid);
    setDirty(true);
    if (cObj) {
      setBillingAddress(cObj.billingAddress || '');
      setShippingAddress(cObj.shippingAddress || cObj.billingAddress || '');
      setGstin(cObj.gstin || '');
    }
  };

  const handleSubmit = async (targetStatus) => {
    const errs = {};
    if (!customerId) errs.customerId = 'Select a customer';
    if (!date) errs.date = 'Invoice date is required';
    if (lines.some((l) => !l.productId || Number(l.quantity) <= 0 || Number(l.ratePaise) <= 0)) {
      errs.lines = 'Each line needs a product, quantity > 0, and rate > 0';
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(isEdit && existing ? existing : {}),
        date,
        dueDate,
        customerId,
        billingAddress,
        shippingAddress,
        gstin,
        isIntraState,
        warehouseId,
        lines,
        taxableTotalPaise: totals.taxableTotalPaise,
        cgstPaise: totals.cgstPaise,
        sgstPaise: totals.sgstPaise,
        igstPaise: totals.igstPaise,
        transportChargesPaise,
        loadingChargesPaise,
        grandTotalPaise: totals.grandTotalPaise,
        paymentInfo: {
          ...paymentInfo,
          transactionDate: date,
        },
        status: targetStatus,
        createdBy: existing?.createdBy || currentUser?.id,
        createdAt: existing?.createdAt || new Date().toISOString(),
        editedBy: isEdit ? currentUser?.id : null,
        approvedBy: targetStatus === 'Issued' ? currentUser?.id : null,
      };
      const saved = await dispatch(saveInvoiceThunk(payload)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Sales Invoice',
          action: targetStatus === 'Issued' ? 'Issued' : 'Saved Draft',
          details: `${saved.invoiceNumber} for ${customer?.name || customerId} (${formatINR(totals.grandTotalPaise)})`,
        })
      );
      setDirty(false);
      dispatch(pushToast({ type: 'success', message: `${saved.invoiceNumber} ${targetStatus === 'Issued' ? 'issued & stock dispatched' : 'saved as draft'}.` }));
      navigate(`/sales/invoices/${saved.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isEdit ? `Edit Invoice — ${existing?.invoiceNumber || ''}` : 'New Sales Invoice'}
        subtitle="Auto-numbered INV/26-27/ • Issuing reduces warehouse stock and posts to Customer Ledger"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/sales/invoices')}>Back</Button>
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSubmit('Draft')}>Save Draft</Button>
            <Button icon={LuSend} loading={saving} onClick={() => handleSubmit('Issued')}>Issue Invoice</Button>
          </div>
        }
      />

      {creditLimitExceeded && (
        <div className="rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning flex items-center gap-2">
          <LuTriangleAlert className="h-4 w-4 shrink-0" />
          <span>
            <strong>Credit Limit Warning:</strong> Customer outstanding ({formatINR(currentOutstanding)}) + this invoice ({formatINR(totals.grandTotalPaise)}) exceeds credit limit of {formatINR(customer.creditLimitPaise)}.
          </span>
        </div>
      )}

      <Card title="Customer & GST Billing Header">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input label="Invoice Number" disabled value={existing?.invoiceNumber || 'Auto (INV/26-27/XXXX)'} />
          <PartySelect partyType="customer" label="Customer" required value={customerId} onChange={handleCustomerSelect} error={errors.customerId} />
          <Input label="Invoice Date" required type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} error={errors.date} />
          <Input label="Due Date" type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setDirty(true); }} />
          <Input label="Customer GSTIN" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} helperText={isIntraState ? 'Intra-state (CGST + SGST)' : 'Inter-state (IGST)'} />
          <Select label="Dispatch Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} />
          <Input label="Billing Address" value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} />
          <Input label="Shipping Address" value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} />
        </div>
      </Card>

      <Card title="Product Lines & GST">
        {errors.lines && <p className="text-xs text-danger mb-2">{errors.lines}</p>}
        <LineItems lines={lines} onChange={(next) => { setLines(next); setDirty(true); }} showGst isIntraState={isIntraState} />
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card title="Payment Details (Mode, RRN & UTR)">
            <PaymentDetailsForm value={paymentInfo} onChange={(v) => { setPaymentInfo(v); setDirty(true); }} />
          </Card>
        </div>

        <Card title="Invoice Totals">
          <div className="space-y-3">
            <MoneyInput label="Transportation Charges" valuePaise={transportChargesPaise} onChangePaise={setTransportChargesPaise} />
            <MoneyInput label="Loading / Unloading" valuePaise={loadingChargesPaise} onChangePaise={setLoadingChargesPaise} />
            <dl className="space-y-1.5 border-t border-border pt-3 text-xs">
              <div className="flex justify-between"><dt className="text-muted">Taxable Value</dt><dd className="tabular-nums-slashed">{formatINR(totals.taxableTotalPaise)}</dd></div>
              {isIntraState ? (
                <>
                  <div className="flex justify-between"><dt className="text-muted">CGST</dt><dd className="tabular-nums-slashed">{formatINR(totals.cgstPaise)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">SGST</dt><dd className="tabular-nums-slashed">{formatINR(totals.sgstPaise)}</dd></div>
                </>
              ) : (
                <div className="flex justify-between"><dt className="text-muted">IGST</dt><dd className="tabular-nums-slashed">{formatINR(totals.igstPaise)}</dd></div>
              )}
              <div className="flex justify-between text-base font-bold pt-2 border-t border-border">
                <dt>Grand Total</dt>
                <dd className="tabular-nums-slashed text-accent">{formatINR(totals.grandTotalPaise)}</dd>
              </div>
            </dl>
          </div>
        </Card>
      </div>
    </div>
  );
}
