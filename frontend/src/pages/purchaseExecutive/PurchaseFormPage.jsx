import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuSend } from 'react-icons/lu';
import { savePurchaseThunk } from '@/store/slices/purchasesSlice';
import { productsSelectors } from '@/store/slices/mastersSlice';
import { addActivityLog, addNotification, pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import PartySelect from '@/components/shared/PartySelect';
import LineItems from '@/components/shared/LineItems';
import MoneyInput from '@/components/shared/MoneyInput';
import FileUploader from '@/components/shared/FileUploader';

export default function PurchaseFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const existing = useSelector((state) => (id ? state.purchases.purchases.find((p) => p.id === id) : null));
  const products = useSelector(productsSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [vendorId, setVendorId] = useState(() => (isEdit && existing ? existing.vendorId : ''));
  const [date, setDate] = useState(() => (isEdit && existing ? existing.date : TODAY_ISO));
  const [dueDate, setDueDate] = useState(() => (isEdit && existing ? existing.dueDate || existing.date : TODAY_ISO));
  const [lines, setLines] = useState(() => {
    if (isEdit && existing?.lines) return existing.lines;
    const p = products[0];
    return [
      {
        id: 'pl-1',
        productId: p?.id || '',
        category: p?.category || '',
        productName: p?.name || '',
        quantity: 10,
        unit: 'Quintal',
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
  const [attachments, setAttachments] = useState(() => (isEdit && existing?.billAttachment ? [existing.billAttachment] : []));
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  const linesTotalPaise = useMemo(() => lines.reduce((s, l) => s + (Number(l.amountPaise) || 0), 0), [lines]);
  const chargesTotalPaise = loadingPaise + transportPaise + labourPaise + commissionPaise + otherExpensesPaise;
  const finalAmountPaise = linesTotalPaise + chargesTotalPaise;

  const handleSave = async (targetStatus) => {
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

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const payload = {
        ...(isEdit && existing ? existing : {}),
        date,
        dueDate,
        vendorId,
        source: existing?.source || 'Manual',
        lines,
        linesTotalPaise,
        loadingPaise,
        transportPaise,
        labourPaise,
        commissionPaise,
        otherExpensesPaise,
        chargesTotalPaise,
        finalAmountPaise,
        status: targetStatus,
        paymentStatus: existing?.paymentStatus || 'Unpaid',
        remarks,
        billAttachment: attachments[0] || null,
        createdBy: existing?.createdBy || currentUser?.id,
        createdAt: existing?.createdAt || nowIso,
        editedBy: isEdit ? currentUser?.id : null,
      };
      const saved = await dispatch(savePurchaseThunk(payload)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Purchase',
          action: isEdit ? 'Updated' : 'Created',
          details: `${isEdit ? 'Updated' : 'Created'} purchase ${saved.voucherNumber} (${targetStatus})`,
        })
      );
      if (targetStatus === 'Pending Approval') {
        dispatch(
          addNotification({
            type: 'Purchase Approval',
            title: 'Purchase awaiting approval',
            message: `${saved.voucherNumber} (${formatINR(finalAmountPaise)}) submitted for approval.`,
            route: `/purchases/${saved.id}`,
            roles: ['OW', 'PM', 'AC'],
          })
        );
      }
      setDirty(false);
      dispatch(pushToast({ type: 'success', message: `${saved.voucherNumber} saved as ${targetStatus}.` }));
      navigate(`/purchases/${saved.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={isEdit ? `Edit Purchase — ${existing?.voucherNumber || ''}` : 'New Purchase Voucher'}
        subtitle="Voucher number is auto-generated from series PUR/26-27/"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/purchases')}>Back</Button>
            <Button variant="secondary" icon={LuSave} loading={saving} onClick={() => handleSave('Draft')}>
              Save Draft
            </Button>
            <Button icon={LuSend} loading={saving} onClick={() => handleSave('Pending Approval')}>
              Submit for Approval
            </Button>
          </div>
        }
      />

      <div className="space-y-4">
        <Card title="Header & Vendor">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Input label="Voucher Number" disabled value={existing?.voucherNumber || 'Auto (PUR/26-27/XXXX)'} />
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
            <Input label="Purchase Date" required type="date" value={date} onChange={(e) => { setDate(e.target.value); setDirty(true); }} error={errors.date} />
            <Input label="Due Date" type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setDirty(true); }} />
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
                label="Vendor Bill Attachment (Optional)"
                multiple={false}
                files={attachments}
                onChange={setAttachments}
              />
            </div>
          </Card>

          <Card title="Live Purchase Summary">
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Items Subtotal</dt>
                <dd className="font-medium tabular-nums-slashed">{formatINR(linesTotalPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Total Charges &amp; Commission</dt>
                <dd className="font-medium tabular-nums-slashed">{formatINR(chargesTotalPaise)}</dd>
              </div>
              <div className="border-t border-border pt-2.5 flex justify-between text-base font-bold">
                <dt>Final Payable</dt>
                <dd className="tabular-nums-slashed text-accent">{formatINR(finalAmountPaise)}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
