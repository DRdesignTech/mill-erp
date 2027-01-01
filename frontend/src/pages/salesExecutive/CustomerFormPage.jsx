import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuCircleAlert } from 'react-icons/lu';
import { customersSelectors, saveCustomerThunk } from '@/store/slices/mastersSlice';
import { selectCustomerBalances } from '@/store/selectors/erpSelectors';
import { addActivityLog, pushToast } from '@/store/actions';
import { PAYMENT_TERMS } from '@/utils/constants';
import { isValidGSTIN, isValidMobile, isValidPAN } from '@/utils/validators';
import { formatINR } from '@/utils/formatters';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/shared/MoneyInput';

function formatStructuredAddress(street, city, state, pincode) {
  const parts = [street, city, state].map((s) => String(s || '').trim()).filter(Boolean);
  if (!parts.length && !String(pincode || '').trim()) return '';
  const base = parts.join(', ');
  const pin = String(pincode || '').trim();
  return pin ? (base ? `${base} - ${pin}` : pin) : base;
}

export default function CustomerFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const existing = useSelector((state) => (id ? customersSelectors.selectById(state, id) : null));
  const balances = useSelector(selectCustomerBalances);
  const count = useSelector(customersSelectors.selectTotal);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [sameAsBilling, setSameAsBilling] = useState(true);
  const [form, setForm] = useState(() =>
    isEdit && existing
      ? {
          ...existing,
          billingStreet: existing.addressLine1 || existing.billingAddress || '',
          billingCity: existing.city || '',
          billingState: existing.state || '',
          billingPincode: existing.pincode || '',
          shippingStreet: '',
          shippingCity: '',
          shippingState: '',
          shippingPincode: '',
        }
      : {
          code: `CUST-${String(count + 1).padStart(3, '0')}`,
          name: '',
          contactPerson: '',
          mobile: '',
          email: '',
          billingAddress: '',
          shippingAddress: '',
          billingStreet: '',
          billingCity: '',
          billingState: '',
          billingPincode: '',
          shippingStreet: '',
          shippingCity: '',
          shippingState: '',
          shippingPincode: '',
          gstin: '',
          pan: '',
          creditLimitPaise: 50000000,
          openingBalancePaise: 0,
          paymentTerms: '15 Days',
          status: 'Active',
        }
  );
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState('');
  const [duplicateMatch, setDuplicateMatch] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  const setField = (k, v) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [k]: v }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: '' }));
  };

  const submitCustomer = async (allowDuplicate = false) => {
    setSaving(true);
    setApiError('');
    setDuplicateMatch(null);
    try {
      const billingCombined = formatStructuredAddress(
        form.billingStreet,
        form.billingCity,
        form.billingState,
        form.billingPincode
      ) || form.billingAddress || '';
      const shippingCombined = sameAsBilling
        ? billingCombined
        : formatStructuredAddress(
            form.shippingStreet,
            form.shippingCity,
            form.shippingState,
            form.shippingPincode
          ) || form.shippingAddress || billingCombined;

      const payload = {
        ...form,
        addressLine1: (form.billingStreet || '').trim(),
        city: (form.billingCity || '').trim(),
        state: (form.billingState || '').trim(),
        pincode: (form.billingPincode || '').trim(),
        billingAddress: billingCombined,
        shippingAddress: shippingCombined,
        gstin: form.gstin ? form.gstin.toUpperCase() : '',
        pan: form.pan ? form.pan.toUpperCase() : '',
        stateCode: form.gstin ? form.gstin.slice(0, 2) : '27',
        allowDuplicate,
      };
      const saved = await dispatch(saveCustomerThunk(payload)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Customers',
          action: isEdit ? 'Updated' : 'Created',
          details: `${isEdit ? 'Updated' : 'Created'} customer ${saved.name}`,
        })
      );
      setDirty(false);
      dispatch(pushToast({ type: 'success', message: `Customer ${saved.name} saved.` }));
      navigate(`/customers/${saved.id}`);
    } catch (err) {
      if (err?.code === 'DUPLICATE_SUSPECTED' && err?.details?.existingParty) {
        setDuplicateMatch(err.details.existingParty);
      }
      const fieldErrs = {};
      (err?.fields || []).forEach((f) => {
        fieldErrs[f.field] = f.message;
      });
      if (Object.keys(fieldErrs).length) setErrors((prev) => ({ ...prev, ...fieldErrs }));
      if (err?.status === 403 || err?.code === 'FORBIDDEN' || /Missing required permission/i.test(err?.message || '')) {
        navigate('/403', { replace: true });
        return;
      }
      setApiError(err?.message || 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.name.trim()) errs.name = 'Customer name is required';
    if (!isValidMobile(form.mobile)) errs.mobile = 'Enter valid 10-digit mobile';
    if (!isValidGSTIN(form.gstin)) errs.gstin = 'Invalid 15-character GSTIN';
    if (!isValidPAN(form.pan)) errs.pan = 'Invalid 10-character PAN (e.g. ABCDE1234F)';
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    await submitCustomer(false);
  };

  const outstanding = isEdit ? balances[id]?.balancePaise || 0 : 0;

  return (
    <form onSubmit={handleSubmit}>
      <PageHeader
        title={isEdit ? `Edit Customer — ${existing?.name || ''}` : 'New Customer'}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/customers')}>Back</Button>
            <Button type="submit" icon={LuSave} loading={saving}>Save Customer</Button>
          </div>
        }
      />

      {apiError && (
        <div className="mb-4 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>
              {apiError}
              {duplicateMatch && ` (Existing: ${duplicateMatch.code} — ${duplicateMatch.name}, ${duplicateMatch.mobile})`}
            </span>
          </div>
          {duplicateMatch && (
            <Button type="button" size="xs" variant="outline" onClick={() => submitCustomer(true)} loading={saving}>
              Create Anyway
            </Button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Customer & GSTIN Information">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Customer Code" value={form.code} disabled />
              <Input label="GSTIN" value={form.gstin} onChange={(e) => setField('gstin', e.target.value.toUpperCase())} error={errors.gstin} className="tabular-nums-slashed" />
            </div>
            <Input
              label="PAN Card Number"
              value={form.pan || ''}
              maxLength={10}
              placeholder="e.g. ABCDE1234F"
              onChange={(e) => setField('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
              error={errors.pan}
              className="tabular-nums-slashed uppercase"
            />
            <Input label="Customer Name" required value={form.name} onChange={(e) => setField('name', e.target.value)} error={errors.name} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setField('contactPerson', e.target.value)} />
              <Input
                label="Mobile Number"
                required
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit mobile (e.g. 9822000000)"
                value={form.mobile}
                onChange={(e) => setField('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
                error={errors.mobile}
              />
            </div>
            <Input label="Email" type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} />
          </div>
        </Card>

        <Card title="Addresses & Credit Terms">
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-surface-alt/35 p-3 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Billing Address</p>
              <Input
                label="Street / Building / Area"
                value={form.billingStreet || ''}
                onChange={(e) => setField('billingStreet', e.target.value)}
                placeholder="e.g. Plot 12, Grain Market Road"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Input
                  label="District / City"
                  value={form.billingCity || ''}
                  onChange={(e) => setField('billingCity', e.target.value)}
                  placeholder="e.g. Nagpur"
                />
                <Input
                  label="State"
                  value={form.billingState || ''}
                  onChange={(e) => setField('billingState', e.target.value)}
                  placeholder="e.g. Maharashtra"
                />
                <Input
                  label="Pincode"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.billingPincode || ''}
                  onChange={(e) => setField('billingPincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="e.g. 440001"
                  className="tabular-nums-slashed"
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-surface-alt/35 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Shipping Address (if different)</p>
                <label className="inline-flex items-center gap-1.5 text-xs text-main cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sameAsBilling}
                    onChange={(e) => {
                      setDirty(true);
                      setSameAsBilling(e.target.checked);
                    }}
                    className="h-3.5 w-3.5 rounded accent-[#303B2E]"
                  />
                  <span>Same as Billing</span>
                </label>
              </div>
              {!sameAsBilling && (
                <>
                  <Input
                    label="Street / Godown / Area"
                    value={form.shippingStreet || ''}
                    onChange={(e) => setField('shippingStreet', e.target.value)}
                    placeholder="e.g. Warehouse 3, MIDC"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <Input
                      label="District / City"
                      value={form.shippingCity || ''}
                      onChange={(e) => setField('shippingCity', e.target.value)}
                      placeholder="e.g. Gondia"
                    />
                    <Input
                      label="State"
                      value={form.shippingState || ''}
                      onChange={(e) => setField('shippingState', e.target.value)}
                      placeholder="e.g. Maharashtra"
                    />
                    <Input
                      label="Pincode"
                      inputMode="numeric"
                      maxLength={6}
                      value={form.shippingPincode || ''}
                      onChange={(e) => setField('shippingPincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="e.g. 441601"
                      className="tabular-nums-slashed"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MoneyInput label="Credit Limit" valuePaise={form.creditLimitPaise} onChangePaise={(p) => setField('creditLimitPaise', p)} />
              <Select label="Payment Terms" options={PAYMENT_TERMS} value={form.paymentTerms} onChange={(e) => setField('paymentTerms', e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MoneyInput label="Opening Balance (Dr)" valuePaise={form.openingBalancePaise} onChangePaise={(p) => setField('openingBalancePaise', p)} />
              <Input label="Calculated Outstanding (Read-Only)" disabled value={formatINR(outstanding)} className="tabular-nums-slashed font-bold" />
            </div>
          </div>
        </Card>
      </div>
    </form>
  );
}
