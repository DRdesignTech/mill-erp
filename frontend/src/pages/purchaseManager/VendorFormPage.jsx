import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft, LuCircleAlert } from 'react-icons/lu';
import { vendorsSelectors, saveVendorThunk, fetchVendorTypesThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { addActivityLog, pushToast } from '@/store/actions';
import { VENDOR_TYPES, PAYMENT_TERMS } from '@/utils/constants';
import { isValidGSTIN, isValidPAN, isValidMobile, isValidIFSC } from '@/utils/validators';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/shared/MoneyInput';

export default function VendorFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const existing = useSelector((state) => (id ? vendorsSelectors.selectById(state, id) : null));
  const vendorTypes = useSelector((state) => state.masters.vendorTypes) || [];
  const count = useSelector(vendorsSelectors.selectTotal);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [lookupTypes, setLookupTypes] = useState([]);

  useEffect(() => {
    dispatch(fetchVendorTypesThunk());
    masterService.lookupVendorTypes().then((list) => {
      if (Array.isArray(list)) setLookupTypes(list);
    }).catch(() => {});
  }, [dispatch]);

  const [form, setForm] = useState(() =>
    isEdit && existing
      ? { ...existing }
      : {
          code: `VND-${String(count + 1).padStart(3, '0')}`,
          name: '',
          contactPerson: '',
          mobile: '',
          email: '',
          address: '',
          addressLine1: '',
          city: '',
          state: '',
          pincode: '',
          gstin: '',
          pan: '',
          bankName: '',
          bankAccount: '',
          ifsc: '',
          vendorType: VENDOR_TYPES[0],
          vendorTypeId: '',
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

  useEffect(() => {
    if (!isEdit || !id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    masterService.getParty(id)
      .then((fresh) => {
        if (fresh) setForm((prev) => ({ ...prev, ...fresh }));
      })
      .catch(() => {});
  }, [isEdit, id]);

  useUnsavedWarning(dirty);

  const setField = (k, v) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [k]: v }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: '' }));
  };

  const submitVendor = async (allowDuplicate = false) => {
    setSaving(true);
    setApiError('');
    setDuplicateMatch(null);
    try {
      const allTypes = vendorTypes.length ? vendorTypes : lookupTypes;
      const matchedType = allTypes.find((t) => t.name === form.vendorType || t.id === form.vendorTypeId);
      const addrParts = [form.addressLine1 || form.address, form.city, form.state].filter((s) => String(s || '').trim());
      const formattedAddr = addrParts.length
        ? `${addrParts.join(', ')}${form.pincode ? ` - ${form.pincode}` : ''}`
        : '';
      const payload = {
        ...form,
        addressLine1: (form.addressLine1 || form.address || '').trim(),
        address: (form.addressLine1 || form.address || '').trim(),
        city: (form.city || '').trim(),
        state: (form.state || '').trim(),
        pincode: (form.pincode || '').trim(),
        billingAddress: formattedAddr || undefined,
        vendorTypeId: matchedType?.id || form.vendorTypeId || undefined,
        gstin: form.gstin ? form.gstin.toUpperCase() : '',
        pan: form.pan ? form.pan.toUpperCase() : '',
        ifsc: form.ifsc ? form.ifsc.toUpperCase() : '',
        stateCode: form.gstin ? form.gstin.slice(0, 2) : '27',
        allowDuplicate,
      };
      const saved = await dispatch(saveVendorThunk(payload)).unwrap();

      if (!isEdit && form.bankName && form.bankAccount && form.ifsc) {
        try {
          await masterService.createPartyBankAccount(saved.id, {
            accountHolder: form.name.trim(),
            bankName: form.bankName.trim(),
            accountNumber: form.bankAccount.trim(),
            ifsc: form.ifsc.trim().toUpperCase(),
            isPrimary: true,
          });
        } catch {
          // Party created; bank account can be added from detail page if needed
        }
      }

      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Vendors',
          action: isEdit ? 'Updated' : 'Created',
          details: `${isEdit ? 'Updated' : 'Created'} vendor ${saved.name}`,
        })
      );
      setDirty(false);
      dispatch(pushToast({ type: 'success', message: `Vendor ${saved.name} saved.` }));
      navigate(`/vendors/${saved.id}`);
    } catch (err) {
      if (err?.code === 'DUPLICATE_SUSPECTED' && err?.details?.existingParty) {
        setDuplicateMatch(err.details.existingParty);
      }
      const fieldErrs = {};
      (err?.fields || []).forEach((f) => {
        fieldErrs[f.field] = f.message;
      });
      if (Object.keys(fieldErrs).length) setErrors((prev) => ({ ...prev, ...fieldErrs }));
      setApiError(err?.message || 'Failed to save vendor.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.name.trim()) errs.name = 'Vendor name is required';
    if (!isValidMobile(form.mobile)) errs.mobile = 'Enter valid 10-digit mobile (starts with 6-9)';
    if (!isValidGSTIN(form.gstin)) errs.gstin = 'Invalid 15-character GSTIN';
    if (!isValidPAN(form.pan)) errs.pan = 'Invalid 10-character PAN';
    if (!isValidIFSC(form.ifsc)) errs.ifsc = 'Invalid 11-character IFSC';
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    await submitVendor(false);
  };

  return (
    <form onSubmit={handleSubmit}>
      <PageHeader
        title={isEdit ? `Edit Vendor — ${existing?.name || ''}` : 'New Vendor'}
        actions={
          <div className="flex gap-2">
            <Button variant="outline" icon={LuArrowLeft} onClick={() => navigate('/vendors')}>
              Back
            </Button>
            <Button type="submit" icon={LuSave} loading={saving}>
              Save Vendor
            </Button>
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
            <Button type="button" size="xs" variant="outline" onClick={() => submitVendor(true)} loading={saving}>
              Create Anyway
            </Button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Basic & Tax Details">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Vendor Code" value={form.code} disabled />
              <Select
                label="Vendor Type"
                required
                options={vendorTypes.length ? vendorTypes.map((t) => t.name) : VENDOR_TYPES}
                value={form.vendorType}
                onChange={(e) => setField('vendorType', e.target.value)}
              />
            </div>
            <Input label="Vendor / Supplier Name" required value={form.name} onChange={(e) => setField('name', e.target.value)} error={errors.name} />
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="GSTIN" value={form.gstin} onChange={(e) => setField('gstin', e.target.value.toUpperCase())} error={errors.gstin} className="tabular-nums-slashed" />
              <Input label="PAN" value={form.pan} onChange={(e) => setField('pan', e.target.value.toUpperCase())} error={errors.pan} className="tabular-nums-slashed" />
            </div>
            <div className="rounded-lg border border-border bg-surface-alt/35 p-3 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Address / Mandi Location</p>
              <Input
                label="Street / Mandi Yard / Area"
                value={form.addressLine1 ?? form.address ?? ''}
                onChange={(e) => {
                  const v = e.target.value;
                  setDirty(true);
                  setForm((prev) => ({ ...prev, addressLine1: v, address: v }));
                }}
                placeholder="e.g. Krishi Upaj Mandi, Shop 14"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Input
                  label="District / City"
                  value={form.city || ''}
                  onChange={(e) => setField('city', e.target.value)}
                  placeholder="e.g. Gondia"
                />
                <Input
                  label="State"
                  value={form.state || ''}
                  onChange={(e) => setField('state', e.target.value)}
                  placeholder="e.g. Maharashtra"
                />
                <Input
                  label="Pincode"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pincode || ''}
                  onChange={(e) => setField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="e.g. 441601"
                  className="tabular-nums-slashed"
                />
              </div>
            </div>
          </div>
        </Card>

        <Card title="Bank & Commercial Terms">
          <div className="space-y-3">
            <Input label="Bank Name" value={form.bankName} onChange={(e) => setField('bankName', e.target.value)} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Bank Account Number" value={form.bankAccount} onChange={(e) => setField('bankAccount', e.target.value)} className="tabular-nums-slashed" />
              <Input label="IFSC Code" value={form.ifsc} onChange={(e) => setField('ifsc', e.target.value.toUpperCase())} error={errors.ifsc} className="tabular-nums-slashed" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Payment Terms" options={PAYMENT_TERMS} value={form.paymentTerms} onChange={(e) => setField('paymentTerms', e.target.value)} />
              <MoneyInput label="Opening Balance (Cr Payable)" valuePaise={form.openingBalancePaise} onChangePaise={(p) => setField('openingBalancePaise', p)} />
            </div>
            <Input label="Email" type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} />
          </div>
        </Card>
      </div>
    </form>
  );
}
