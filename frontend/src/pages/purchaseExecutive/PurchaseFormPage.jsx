import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuSend } from 'react-icons/lu';
import {
  fetchPurchaseByIdThunk,
  calculatePurchaseTotalsThunk,
  savePurchaseThunk,
  submitPurchaseThunk,
  uploadPurchaseAttachmentThunk,
} from '@/store/thunks/purchaseThunks';
import { productsSelectors, fetchPartiesThunk, fetchProductsThunk } from '@/store/slices/mastersSlice';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, toPaise } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import PartySelect from '@/components/shared/PartySelect';
import LineItems from '@/components/shared/LineItems';
import MoneyInput from '@/components/shared/MoneyInput';
import FileUploader from '@/components/shared/FileUploader';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function PurchaseFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const existing = useSelector((state) => {
    if (!id) return null;
    if (state.purchases.selectedPurchase?.id === id) return state.purchases.selectedPurchase;
    return state.purchases.purchases.find((p) => p.id === id) || null;
  });
  const calculatedTotals = useSelector((state) => state.purchases.calculatedTotals);
  const products = useSelector(productsSelectors.selectAll);

  const [vendorId, setVendorId] = useState(() => (isEdit && existing ? existing.vendorId : ''));
  const [date, setDate] = useState(() => (isEdit && existing ? existing.purchaseDate || existing.date : TODAY_ISO));
  const [billNumber, setBillNumber] = useState(() => (isEdit && existing ? existing.billNumber || '' : ''));
  const [billDate, setBillDate] = useState(() => (isEdit && existing ? existing.billDate || '' : ''));
  const [lines, setLines] = useState(() => {
    if (isEdit && existing?.lines?.length) return existing.lines;
    const p = products[0];
    return [
      {
        id: 'pl-1',
        productId: p?.id || '',
        category: p?.category || '',
        productName: p?.name || '',
        quantity: 10,
        unit: p?.defaultUnit || 'Quintal',
        weightKg: 1000,
        ratePaise: p?.defaultRatePerQuintalPaise || 235000,
        amountPaise: (p?.defaultRatePerQuintalPaise || 235000) * 10,
      },
    ];
  });
  const [loadingPaise, setLoadingPaise] = useState(() => (isEdit && existing ? existing.loadingPaise || 0 : 0));
  const [transportPaise, setTransportPaise] = useState(() => (isEdit && existing ? existing.transportPaise || 0 : 0));
  const [labourPaise, setLabourPaise] = useState(() => (isEdit && existing ? existing.labourPaise || 0 : 0));
  const [commissionPaise, setCommissionPaise] = useState(() => (isEdit && existing ? existing.commissionPaise || 0 : 0));
  const [otherExpensesPaise, setOtherExpensesPaise] = useState(() => (isEdit && existing ? existing.otherExpensesPaise || 0 : 0));
  const [remarks, setRemarks] = useState(() => (isEdit && existing ? existing.remarks || '' : ''));
  const [attachments, setAttachments] = useState([]);
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);

  useUnsavedWarning(dirty);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
    dispatch(fetchProductsThunk({ isActive: 'true', pageSize: 100 }));
    if (isEdit && id) {
      dispatch(fetchPurchaseByIdThunk(id))
        .unwrap()
        .then((p) => {
          if (!p) return;
          setVendorId(p.vendorId || '');
          setDate(p.purchaseDate || p.date || TODAY_ISO);
          setBillNumber(p.billNumber || '');
          setBillDate(p.billDate || '');
          if (p.lines?.length) setLines(p.lines);
          setLoadingPaise(p.loadingPaise || 0);
          setTransportPaise(p.transportPaise || 0);
          setLabourPaise(p.labourPaise || 0);
          setCommissionPaise(p.commissionPaise || 0);
          setOtherExpensesPaise(p.otherExpensesPaise || 0);
          setRemarks(p.remarks || '');
        })
        .catch(() => {});
    }
  }, [dispatch, isEdit, id]);

  useEffect(() => {
    const validLines = lines.filter((l) => l.productId && Number(l.quantity) > 0 && Number(l.ratePaise) > 0);
    if (!validLines.length) return;
    const timer = setTimeout(() => {
      dispatch(
        calculatePurchaseTotalsThunk({
          lines: validLines,
          loadingPaise,
          transportPaise,
          labourPaise,
          commissionPaise,
          otherExpensesPaise,
        })
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [dispatch, lines, loadingPaise, transportPaise, labourPaise, commissionPaise, otherExpensesPaise]);

  const linesTotalPaise = useMemo(() => {
    if (calculatedTotals?.totals?.subtotal) return toPaise(calculatedTotals.totals.subtotal);
    return lines.reduce((s, l) => s + (Number(l.amountPaise) || 0), 0);
  }, [calculatedTotals, lines]);

  const chargesTotalPaise = useMemo(() => {
    if (calculatedTotals?.totals?.chargesAdd !== undefined) {
      return toPaise(calculatedTotals.totals.chargesAdd) - toPaise(calculatedTotals.totals.chargesDeduct || 0);
    }
    return loadingPaise + transportPaise + labourPaise + commissionPaise + otherExpensesPaise;
  }, [calculatedTotals, loadingPaise, transportPaise, labourPaise, commissionPaise, otherExpensesPaise]);

  const finalAmountPaise = useMemo(() => {
    if (calculatedTotals?.totals?.netPayable) return toPaise(calculatedTotals.totals.netPayable);
    return linesTotalPaise + chargesTotalPaise;
  }, [calculatedTotals, linesTotalPaise, chargesTotalPaise]);

  const handleSave = async (submitAfter = false, confirmDuplicate = false, duplicateReason = '') => {
    const errs = {};
    if (!vendorId) errs.vendorId = 'Select a vendor';
    if (!date) errs.date = 'Purchase date is required';
    if (lines.some((l) => !l.productId || Number(l.quantity) <= 0 || Number(l.ratePaise) <= 0)) {
      errs.lines = 'Each line must have a product, quantity > 0, and rate > 0';
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const payload = {
        isEdit,
        id,
        version: existing?.version,
        purchaseDate: date,
        vendorId,
        billNumber: billNumber.trim() || null,
        billDate: billDate || null,
        remarks: remarks.trim() || null,
        confirmDuplicate,
        ...(duplicateReason ? { duplicateReason: String(duplicateReason).trim() } : {}),
        lines,
        loadingPaise,
        transportPaise,
        labourPaise,
        commissionPaise,
        otherExpensesPaise,
      };

      const saved = await dispatch(savePurchaseThunk(payload)).unwrap();

      for (const att of attachments) {
        if (att.rawFile) {
          await dispatch(uploadPurchaseAttachmentThunk({ purchaseId: saved.id, file: att.rawFile })).unwrap();
        }
      }

      if (submitAfter && (saved.status === 'Draft' || saved.status === 'Returned')) {
        await dispatch(submitPurchaseThunk({ id: saved.id, confirmDuplicate })).unwrap();
      }

      setDirty(false);
      navigate(`/purchases/${saved.id}`);
    } catch (err) {
      if (
        err?.code === 'DUPLICATE_PURCHASE_REASON_REQUIRED' ||
        err?.code === 'DUPLICATE_PURCHASE' ||
        err?.status === 409
      ) {
        setDuplicatePrompt({
          message: err.message || 'Possible duplicate purchase detected for this vendor, bill or date/product.',
          submitAfter,
          requireReason: err?.code === 'DUPLICATE_PURCHASE_REASON_REQUIRED' || true,
        });
        return;
      }
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save purchase.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={isEdit ? `Edit Purchase — ${existing?.voucherNumber || ''}` : 'New Purchase Voucher'}
        subtitle="Voucher number is assigned automatically upon first submission (PUR/YY-YY/XXXX)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/purchases')}>Back</Button>
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSave(false, false)}>
              Save Draft
            </Button>
            <Button icon={LuSend} loading={saving} onClick={() => handleSave(true, false)}>
              Save &amp; Submit
            </Button>
          </div>
        }
      />

      <div className="space-y-4">
        <Card title="Header & Vendor">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <Input label="Voucher Number" disabled value={existing?.voucherNumber || 'Assigned on submit'} />
            <PartySelect
              partyType="vendor"
              label="Vendor / Mandi Supplier"
              required
              value={vendorId}
              onChange={(v) => {
                setVendorId(v);
                setDirty(true);
              }}
              error={errors.vendorId}
            />
            <Input
              label="Purchase Date"
              required
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setDirty(true);
              }}
              error={errors.date}
            />
            <Input
              label="Vendor Bill #"
              placeholder="e.g. INV-MD-102"
              value={billNumber}
              onChange={(e) => {
                setBillNumber(e.target.value);
                setDirty(true);
              }}
            />
            <Input
              label="Vendor Bill Date"
              type="date"
              value={billDate}
              onChange={(e) => {
                setBillDate(e.target.value);
                setDirty(true);
              }}
            />
          </div>
        </Card>

        <Card title="Product Lines">
          {errors.lines && <p className="text-xs text-danger mb-2">{errors.lines}</p>}
          <LineItems
            lines={lines}
            onChange={(next) => {
              setLines(next);
              setDirty(true);
            }}
          />
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card title="Mandi & Transport Charges" className="lg:col-span-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <MoneyInput label="Loading Charges" valuePaise={loadingPaise} onChangePaise={(p) => { setLoadingPaise(p); setDirty(true); }} />
              <MoneyInput label="Transportation" valuePaise={transportPaise} onChangePaise={(p) => { setTransportPaise(p); setDirty(true); }} />
              <MoneyInput label="Labour Charges" valuePaise={labourPaise} onChangePaise={(p) => { setLabourPaise(p); setDirty(true); }} />
              <MoneyInput label="Market Commission" valuePaise={commissionPaise} onChangePaise={(p) => { setCommissionPaise(p); setDirty(true); }} />
              <MoneyInput label="Other Expenses" valuePaise={otherExpensesPaise} onChangePaise={(p) => { setOtherExpensesPaise(p); setDirty(true); }} />
              <Input label="Remarks" value={remarks} onChange={(e) => { setRemarks(e.target.value); setDirty(true); }} />
            </div>
            <div className="mt-4">
              <FileUploader
                label="Vendor Bill Attachment (Optional, uploaded with purchase)"
                multiple
                uploadToServer={false}
                files={attachments}
                onChange={setAttachments}
                helperText="PDF, JPG, JPEG, PNG up to 10 MB"
              />
            </div>
          </Card>

          <Card title="Live Purchase Summary" subtitle={calculatedTotals ? 'Server-verified calculation' : 'Live estimate'}>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Items Subtotal</dt>
                <dd className="font-medium tabular-nums-slashed">{formatINR(linesTotalPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Net Charges</dt>
                <dd className="font-medium tabular-nums-slashed">{formatINR(chargesTotalPaise)}</dd>
              </div>
              {calculatedTotals?.totals?.taxTotal && toPaise(calculatedTotals.totals.taxTotal) > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">Tax Total</dt>
                  <dd className="font-medium tabular-nums-slashed">{formatINR(toPaise(calculatedTotals.totals.taxTotal))}</dd>
                </div>
              )}
              {calculatedTotals?.totals?.roundOff && Number(calculatedTotals.totals.roundOff) !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted">Round Off</dt>
                  <dd className="font-medium tabular-nums-slashed">₹{calculatedTotals.totals.roundOff}</dd>
                </div>
              )}
              <div className="border-t border-border pt-2.5 flex justify-between text-base font-bold">
                <dt>Net Payable</dt>
                <dd className="tabular-nums-slashed text-accent">{formatINR(finalAmountPaise)}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(duplicatePrompt)}
        onClose={() => setDuplicatePrompt(null)}
        requireReason={Boolean(duplicatePrompt?.requireReason)}
        reasonLabel="Reason for saving possible duplicate"
        reasonPlaceholder="Explain why this is a separate purchase (min 5 characters)..."
        onConfirm={(reason) => {
          const submitAfter = Boolean(duplicatePrompt?.submitAfter);
          setDuplicatePrompt(null);
          handleSave(submitAfter, true, reason || '');
        }}
        title="Possible Duplicate Purchase"
        message={duplicatePrompt?.message || 'A similar purchase already exists. Confirm saving anyway?'}
        confirmLabel="Save Anyway"
        confirmVariant="warning"
      />
    </div>
  );
}
