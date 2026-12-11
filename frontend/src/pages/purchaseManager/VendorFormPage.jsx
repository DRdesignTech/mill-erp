import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams } from 'react-router';
import { LuSave, LuArrowLeft } from 'react-icons/lu';
import { vendorsSelectors, saveVendorThunk } from '@/store/slices/mastersSlice';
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
  const count = useSelector(vendorsSelectors.selectTotal);
  const currentUser = useSelector((state) => state.auth.currentUser);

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
          gstin: '',
          pan: '',
          bankName: '',
          bankAccount: '',
          ifsc: '',
          vendorType: VENDOR_TYPES[0],
          openingBalancePaise: 0,
          paymentTerms: '15 Days',
          status: 'Active',
        }
  );
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useUnsavedWarning(dirty);

  const setField = (k, v) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [k]: v }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: '' }));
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

    setSaving(true);
    try {
      const payload = {
        ...form,
        gstin: form.gstin.toUpperCase(),
        pan: form.pan.toUpperCase(),
        ifsc: form.ifsc.toUpperCase(),
        stateCode: form.gstin ? form.gstin.slice(0, 2) : '27',
      };
      const saved = await dispatch(saveVendorThunk(payload)).unwrap();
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
    } finally {
      setSaving(false);
    }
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Basic & Tax Details">
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Vendor Code" value={form.code} onChange={(e) => setField('code', e.target.value)} />
              <Select label="Vendor Type" required options={VENDOR_TYPES} value={form.vendorType} onChange={(e) => setField('vendorType', e.target.value)} />
            </div>
            <Input label="Vendor / Supplier Name" required value={form.name} onChange={(e) => setField('name', e.target.value)} error={errors.name} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Contact Person" value={form.contactPerson} onChange={(e) => setField('contactPerson', e.target.value)} />
              <Input label="Mobile Number" required value={form.mobile} onChange={(e) => setField('mobile', e.target.value)} error={errors.mobile} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="GSTIN" value={form.gstin} onChange={(e) => setField('gstin', e.target.value.toUpperCase())} error={errors.gstin} className="tabular-nums-slashed" />
              <Input label="PAN" value={form.pan} onChange={(e) => setField('pan', e.target.value.toUpperCase())} error={errors.pan} className="tabular-nums-slashed" />
            </div>
            <Input label="Address / Mandi Location" value={form.address} onChange={(e) => setField('address', e.target.value)} />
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
