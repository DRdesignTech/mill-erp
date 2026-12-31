import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuSend, LuTriangleAlert, LuCalculator } from 'react-icons/lu';
import { customersSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk, fetchProductsThunk, fetchWarehousesThunk } from '@/store/thunks/masterThunks';
import { fetchStockByWarehouseThunk } from '@/store/thunks/inventoryThunks';
import {
  fetchSalesInvoiceByIdThunk,
  saveSalesInvoiceThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { pushToast } from '@/store/actions';
import { COMPANY_STATE_CODE, TODAY_ISO } from '@/utils/constants';
import { formatINR, toPaise } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import PartySelect from '@/components/shared/PartySelect';
import LineItems from '@/components/shared/LineItems';
import MoneyInput from '@/components/shared/MoneyInput';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const API_UNIT_TO_UI = { KG: 'KG', QUINTAL: 'Quintal', TON: 'Ton', BAG: 'Bags' };
const UI_UNIT_TO_API = { KG: 'KG', Quintal: 'QUINTAL', Ton: 'TON', Bags: 'BAG', Bag: 'BAG', QUINTAL: 'QUINTAL', TON: 'TON', BAG: 'BAG' };

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

function addDaysIso(dateStr, days = 15) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function InvoiceFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const existing = useSelector((state) => {
    if (!id) return null;
    if (state.salesFinance.selectedInvoice?.id === id) return state.salesFinance.selectedInvoice;
    return state.salesFinance.invoices.find((i) => i.id === id) || null;
  });
  const customersMap = useSelector(customersSelectors.selectEntities);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const byWarehouse = useSelector((state) => state.inventory.byWarehouse || []);

  const [customerId, setCustomerId] = useState(() => (isEdit && existing ? existing.customerId || '' : ''));
  const [date, setDate] = useState(() => (isEdit && existing ? existing.invoiceDate || existing.date || todayCalendarIso() : todayCalendarIso()));
  const [dueDate, setDueDate] = useState(() => (isEdit && existing ? existing.dueDate || '' : addDaysIso(todayCalendarIso(), 15)));
  const [warehouseOverride, setWarehouseOverride] = useState(() => (isEdit && existing ? existing.warehouseId || '' : ''));
  const [billingAddress, setBillingAddress] = useState(() => (isEdit && existing ? existing.billingAddress || '' : ''));
  const [shippingAddress, setShippingAddress] = useState(() => (isEdit && existing ? existing.shippingAddress || '' : ''));
  const [gstin, setGstin] = useState(() => (isEdit && existing ? existing.customerGstin || existing.gstin || '' : ''));
  const [vehicleNumber, setVehicleNumber] = useState(() => (isEdit && existing ? existing.vehicleNumber || '' : ''));
  const [remarks, setRemarks] = useState(() => (isEdit && existing ? existing.remarks || '' : ''));
  const [lines, setLines] = useState(() =>
    isEdit && Array.isArray(existing?.lines) && existing.lines.length > 0
      ? existing.lines.map((l) => ({ ...l, unit: API_UNIT_TO_UI[l.unit] || l.unit || 'Quintal' }))
      : []
  );
  const [transportChargesPaise, setTransportChargesPaise] = useState(() => (isEdit && existing ? existing.transportChargesPaise || 0 : 0));
  const [loadingChargesPaise, setLoadingChargesPaise] = useState(() => (isEdit && existing ? existing.loadingChargesPaise || 0 : 0));
  const [juteBoriChargesPaise, setJuteBoriChargesPaise] = useState(() => (isEdit && existing ? existing.juteBoriChargesPaise || 0 : 0));
  const [otherChargesPaise, setOtherChargesPaise] = useState(() => (isEdit && existing ? existing.otherChargesPaise || 0 : 0));

  const [outstandingInfo, setOutstandingInfo] = useState(null);
  const [serverTotals, setServerTotals] = useState(null);
  const [calculating, setCalculating] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [overridePrompt, setOverridePrompt] = useState(null); // { message, targetStatus }

  useUnsavedWarning(dirty);

  const warehouseId = warehouseOverride || warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || '';

  const stockByProductId = useMemo(() => {
    const map = {};
    if (!warehouseId) return map;
    for (const row of byWarehouse) {
      if (row.warehouseId === warehouseId) {
        map[row.productId] = Number(row.quantityKg || 0);
      }
    }
    return map;
  }, [byWarehouse, warehouseId]);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    dispatch(fetchStockByWarehouseThunk({ pageSize: 100 }));
    dispatch(fetchProductsThunk({ pageSize: 100 }))
      .unwrap()
      .then((res) => {
        const list = res?.items || res || [];
        if (!isEdit && list.length > 0) {
          setLines((prev) => {
            if (prev.length > 0) return prev;
            const p = list[0];
            const ratePaise = p?.defaultRatePerQuintalPaise || 450000;
            const qty = 5;
            const taxable = ratePaise * qty;
            const gstRate = p?.gstRate ?? 5;
            const gst = Math.round((taxable * gstRate) / 100);
            const half = Math.round(gst / 2);
            return [
              {
                id: `il-${Date.now()}`,
                productId: p.id,
                productName: p.name,
                hsn: p.hsn || '100630',
                quantity: qty,
                unit: API_UNIT_TO_UI[p.unit] || p.defaultUnit || 'Quintal',
                weightKg: qty * 100,
                ratePaise,
                discountPaise: 0,
                taxablePaise: taxable,
                gstRate,
                cgstPaise: half,
                sgstPaise: gst - half,
                igstPaise: 0,
                lineTotalPaise: taxable + gst,
              },
            ];
          });
        }
      })
      .catch(() => {});

    if (isEdit && id) {
      dispatch(fetchSalesInvoiceByIdThunk(id))
        .unwrap()
        .then((inv) => {
          if (!inv) return;
          setCustomerId(inv.customerId || '');
          setDate(inv.invoiceDate || inv.date || todayCalendarIso());
          setDueDate(inv.dueDate || '');
          setWarehouseOverride(inv.warehouseId || '');
          setBillingAddress(inv.billingAddress || '');
          setShippingAddress(inv.shippingAddress || '');
          setGstin(inv.customerGstin || inv.gstin || '');
          setVehicleNumber(inv.vehicleNumber || '');
          setRemarks(inv.remarks || '');
          setTransportChargesPaise(inv.transportChargesPaise || 0);
          setLoadingChargesPaise(inv.loadingChargesPaise || 0);
          setJuteBoriChargesPaise(inv.juteBoriChargesPaise || 0);
          setOtherChargesPaise(inv.otherChargesPaise || 0);
          if (Array.isArray(inv.lines) && inv.lines.length > 0) {
            setLines(inv.lines.map((l) => ({ ...l, unit: API_UNIT_TO_UI[l.unit] || l.unit || 'Quintal' })));
          }
          if (inv.customerId && /^[0-9a-f-]{36}$/i.test(inv.customerId)) {
            salesFinanceService.fetchCustomerOutstanding(inv.customerId).then(setOutstandingInfo).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, [dispatch, isEdit, id]);

  const customer = customerId ? customersMap[customerId] : null;
  const companyStatePrefix = COMPANY_STATE_CODE;
  const isIntraState = !gstin || gstin.slice(0, 2) === companyStatePrefix;

  const clientTotals = useMemo(() => {
    const taxableTotalPaise = lines.reduce((s, l) => s + (Number(l.taxablePaise) || 0), 0);
    const rawGst = lines.reduce((s, l) => s + Math.round(((Number(l.taxablePaise) || 0) * (Number(l.gstRate) || 0)) / 100), 0);
    const cgstPaise = isIntraState ? Math.round(rawGst / 2) : 0;
    const sgstPaise = isIntraState ? rawGst - cgstPaise : 0;
    const igstPaise = isIntraState ? 0 : rawGst;
    const chargesPaise = (transportChargesPaise || 0) + (loadingChargesPaise || 0) + (juteBoriChargesPaise || 0) + (otherChargesPaise || 0);
    const grandTotalPaise = taxableTotalPaise + cgstPaise + sgstPaise + igstPaise + chargesPaise;
    return { taxableTotalPaise, cgstPaise, sgstPaise, igstPaise, chargesPaise, grandTotalPaise };
  }, [lines, isIntraState, transportChargesPaise, loadingChargesPaise, juteBoriChargesPaise, otherChargesPaise]);

  const displayedTotals = useMemo(() => {
    if (!serverTotals) return clientTotals;
    return {
      taxableTotalPaise: toPaise(serverTotals.taxableTotal),
      cgstPaise: toPaise(serverTotals.cgstTotal),
      sgstPaise: toPaise(serverTotals.sgstTotal),
      igstPaise: toPaise(serverTotals.igstTotal),
      chargesPaise: toPaise(serverTotals.chargesTotal),
      grandTotalPaise: toPaise(serverTotals.grandTotal),
    };
  }, [serverTotals, clientTotals]);

  const currentOutstandingPaise = outstandingInfo
    ? toPaise(outstandingInfo.totalOutstanding ?? outstandingInfo.netOutstanding ?? 0)
    : 0;
  const creditLimitPaise = outstandingInfo?.creditLimit
    ? toPaise(outstandingInfo.creditLimit)
    : customer?.creditLimitPaise || 0;
  const creditLimitExceeded =
    creditLimitPaise > 0 && currentOutstandingPaise + displayedTotals.grandTotalPaise > creditLimitPaise;

  const buildApiPayload = (extraFlags = {}) => ({
    customerId,
    warehouseId: warehouseId || undefined,
    invoiceDate: date,
    dueDate: dueDate || null,
    billingAddress: billingAddress.trim() || null,
    shippingAddress: shippingAddress.trim() || null,
    customerGstin: gstin.trim() || null,
    placeOfSupplyState: gstin.trim().length >= 2 ? gstin.trim().slice(0, 2) : null,
    transportCharges: (transportChargesPaise / 100).toFixed(2),
    loadingCharges: (loadingChargesPaise / 100).toFixed(2),
    juteBoriCharges: (juteBoriChargesPaise / 100).toFixed(2),
    otherCharges: (otherChargesPaise / 100).toFixed(2),
    vehicleNumber: vehicleNumber.trim() || null,
    remarks: remarks.trim() || null,
    lines: lines.map((l) => ({
      productId: l.productId,
      warehouseId: l.warehouseId || warehouseId || undefined,
      quantity: Number(l.quantity),
      unit: UI_UNIT_TO_API[l.unit] || 'QUINTAL',
      rate: ((Number(l.ratePaise) || 0) / 100).toFixed(2),
      discountAmount: ((Number(l.discountPaise) || 0) / 100).toFixed(2),
      gstRate: Number(l.gstRate) || 0,
      hsnCode: l.hsn || undefined,
    })),
    ...extraFlags,
  });

  const handleServerCalculate = async () => {
    if (!customerId || lines.length === 0 || lines.some((l) => !l.productId || Number(l.quantity) <= 0)) return;
    setCalculating(true);
    try {
      const calc = await salesFinanceService.calculateSalesInvoice(buildApiPayload());
      setServerTotals(calc);
      dispatch(pushToast({ type: 'info', title: 'Server GST Calculated', message: `Grand Total: ₹${calc.grandTotal}` }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Calculation error', message: err?.message }));
    } finally {
      setCalculating(false);
    }
  };

  const handleCustomerSelect = (cid, cObj) => {
    setCustomerId(cid);
    setDirty(true);
    setServerTotals(null);
    if (cid && /^[0-9a-f-]{36}$/i.test(cid)) {
      salesFinanceService.fetchCustomerOutstanding(cid).then(setOutstandingInfo).catch(() => setOutstandingInfo(null));
    } else {
      setOutstandingInfo(null);
    }
    if (cObj) {
      setBillingAddress(cObj.billingAddress || cObj.address || '');
      setShippingAddress(cObj.shippingAddress || cObj.billingAddress || cObj.address || '');
      setGstin(cObj.gstin || '');
      const termsLabel = String(cObj.paymentTermsNote || cObj.paymentTerms || '').trim();
      if (termsLabel.toLowerCase() === 'not applicable') {
        setDueDate('');
      } else if (Number(cObj.paymentTermsDays) > 0) {
        setDueDate(addDaysIso(date, Number(cObj.paymentTermsDays)));
      } else {
        setDueDate(date);
      }
    }
  };

  const handleSubmit = async (submitAfterSave, extra = {}) => {
    setFormError('');
    const errs = {};
    if (!customerId) errs.customerId = 'Select a customer';
    if (!date) errs.date = 'Invoice date is required';
    if (!lines.length || lines.some((l) => !l.productId || Number(l.quantity) <= 0 || Number(l.ratePaise) <= 0)) {
      errs.lines = 'Each line needs a product, quantity > 0, and rate > 0';
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const saved = await dispatch(
        saveSalesInvoiceThunk({
          isEdit,
          id: existing?.id,
          ...(isEdit && existing?.version ? { version: existing.version } : {}),
          submitAfterSave,
          ...buildApiPayload(extra),
        })
      ).unwrap();
      for (const w of saved?.warnings || []) {
        dispatch(pushToast({ type: 'warning', title: 'Invoice Warning', message: w.message || String(w) }));
      }
      setDirty(false);
      navigate(`/sales/invoices/${saved.id}`);
    } catch (err) {
      if (err?.code === 'CREDIT_LIMIT_EXCEEDED' && can('sales.creditlimit.override') && !extra.overrideCreditLimit) {
        setOverridePrompt({
          message: `${err.message}. Do you want to override the customer credit limit with a reason?`,
          submitAfterSave,
        });
      } else if (err?.code === 'DUPLICATE_DOCUMENT' && !extra.confirmDuplicate) {
        setOverridePrompt({
          message: `${err.message}. Confirm duplicate creation?`,
          submitAfterSave,
          isDuplicate: true,
        });
      } else {
        setFormError(err?.message || 'Failed to save sales invoice');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isEdit ? `Edit Invoice — ${existing?.invoiceNumber || 'Draft'}` : 'New Sales Invoice'}
        subtitle="Server-verified GST (CGST+SGST / IGST), auto-dispatch from godown, and customer credit checks"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/sales/invoices')}>Back</Button>
            <Button variant="outline" icon={LuCalculator} loading={calculating} onClick={handleServerCalculate}>
              Verify GST
            </Button>
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSubmit(false)}>
              Save Draft
            </Button>
            <Button icon={LuSend} loading={saving} onClick={() => handleSubmit(true)}>
              Submit / Issue Invoice
            </Button>
          </div>
        }
      />

      {formError && (
        <div className="rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
          {formError}
        </div>
      )}

      {creditLimitExceeded && (
        <div className="rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-xs text-warning flex items-center gap-2">
          <LuTriangleAlert className="h-4 w-4 shrink-0" />
          <span>
            <strong>Credit Limit Warning:</strong> Customer outstanding ({formatINR(currentOutstandingPaise)}) + this invoice ({formatINR(displayedTotals.grandTotalPaise)}) exceeds credit limit of {formatINR(creditLimitPaise)}.
          </span>
        </div>
      )}

      <Card title="Customer & GST Billing Header">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input label="Invoice Number" disabled value={existing?.invoiceNumber || 'Auto on Submit'} />
          <PartySelect partyType="customer" label="Customer" required value={customerId} onChange={handleCustomerSelect} error={errors.customerId} />
          <Input label="Invoice Date" required type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} error={errors.date} />
          <Input
            label="Due Date"
            type="date"
            value={dueDate}
            onChange={(e) => { setDueDate(e.target.value); setDirty(true); }}
            helperText={
              customer?.paymentTermsNote || customer?.paymentTerms
                ? `Customer terms: ${customer.paymentTermsNote || customer.paymentTerms}${String(customer.paymentTermsNote || customer.paymentTerms).toLowerCase() === 'not applicable' ? ' (no due date)' : ''}`
                : undefined
            }
          />
          <Input label="Customer GSTIN" value={gstin} onChange={(e) => { setGstin(e.target.value.toUpperCase()); setServerTotals(null); }} helperText={isIntraState ? 'Intra-state (CGST + SGST)' : 'Inter-state (IGST)'} />
          <Select label="Dispatch Godown" options={warehouses.map((w) => ({ value: w.id, label: w.name }))} value={warehouseId} onChange={(e) => setWarehouseOverride(e.target.value)} />
          <Input label="Billing Address" value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} />
          <Input label="Shipping Address" value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} />
          <Input label="Vehicle Number (Optional)" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="MH-35-AB-1234" />
          <Input label="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} containerClassName="sm:col-span-3" />
        </div>
      </Card>

      <Card title="Product Lines & GST">
        {errors.lines && <p className="text-xs text-danger mb-2">{errors.lines}</p>}
        <LineItems
          lines={lines}
          onChange={(next) => { setLines(next); setServerTotals(null); setDirty(true); }}
          showGst
          isIntraState={isIntraState}
          stockByProductId={stockByProductId}
          filterToStocked
        />
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Card title="Credit & Dispatch Summary">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-muted">Live Customer Outstanding</p>
                <p className="text-sm font-bold tabular-nums-slashed">{formatINR(currentOutstandingPaise)}</p>
              </div>
              <div>
                <p className="text-muted">Credit Limit</p>
                <p className="text-sm font-bold tabular-nums-slashed">{creditLimitPaise > 0 ? formatINR(creditLimitPaise) : 'No limit'}</p>
              </div>
              <div>
                <p className="text-muted">Supply Type</p>
                <p className="text-sm font-bold">{serverTotals?.supplyType || (isIntraState ? 'INTRA_STATE' : 'INTER_STATE')}</p>
              </div>
            </div>
          </Card>
        </div>

        <Card title="Invoice Totals">
          <div className="space-y-3">
            <MoneyInput label="Transportation Charges" valuePaise={transportChargesPaise} onChangePaise={(v) => { setTransportChargesPaise(v); setServerTotals(null); }} />
            <MoneyInput label="Loading / Unloading" valuePaise={loadingChargesPaise} onChangePaise={(v) => { setLoadingChargesPaise(v); setServerTotals(null); }} />
            <MoneyInput label="Jute / Bori Charge" valuePaise={juteBoriChargesPaise} onChangePaise={(v) => { setJuteBoriChargesPaise(v); setServerTotals(null); }} />
            <MoneyInput label="Other Charges" valuePaise={otherChargesPaise} onChangePaise={(v) => { setOtherChargesPaise(v); setServerTotals(null); }} />
            <dl className="space-y-1.5 border-t border-border pt-3 text-xs">
              <div className="flex justify-between"><dt className="text-muted">Taxable Value</dt><dd className="tabular-nums-slashed">{formatINR(displayedTotals.taxableTotalPaise)}</dd></div>
              {isIntraState ? (
                <>
                  <div className="flex justify-between"><dt className="text-muted">CGST</dt><dd className="tabular-nums-slashed">{formatINR(displayedTotals.cgstPaise)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">SGST</dt><dd className="tabular-nums-slashed">{formatINR(displayedTotals.sgstPaise)}</dd></div>
                </>
              ) : (
                <div className="flex justify-between"><dt className="text-muted">IGST</dt><dd className="tabular-nums-slashed">{formatINR(displayedTotals.igstPaise)}</dd></div>
              )}
              <div className="flex justify-between text-base font-bold pt-2 border-t border-border">
                <dt>Grand Total</dt>
                <dd className="tabular-nums-slashed text-accent">{formatINR(displayedTotals.grandTotalPaise)}</dd>
              </div>
            </dl>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(overridePrompt)}
        onClose={() => setOverridePrompt(null)}
        onConfirm={async (reason) => {
          const p = overridePrompt;
          setOverridePrompt(null);
          if (p.isDuplicate) {
            await handleSubmit(p.submitAfterSave, { confirmDuplicate: true });
          } else {
            await handleSubmit(p.submitAfterSave, { overrideCreditLimit: true, overrideReason: reason });
          }
        }}
        title={overridePrompt?.isDuplicate ? 'Confirm Duplicate Invoice' : 'Credit Limit Exceeded — Override'}
        message={overridePrompt?.message || ''}
        confirmLabel="Proceed Anyway"
        requireReason={!overridePrompt?.isDuplicate}
      />
    </div>
  );
}
