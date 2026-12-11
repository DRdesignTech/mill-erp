import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuDatabase, LuCircleCheck } from 'react-icons/lu';
import { saveCompanySettingsThunk } from '@/store/slices/adminSlice';
import { addActivityLog, pushToast } from '@/store/actions';
import { isValidGSTIN, isValidPAN, isValidMobile } from '@/utils/validators';
import { formatDateTime } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function CompanySettingsPage() {
  const dispatch = useDispatch();
  const settings = useSelector((state) => state.admin.companySettings);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const [form, setForm] = useState(() => JSON.parse(JSON.stringify(settings)));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!isValidGSTIN(form.gstin)) return setError('Invalid GSTIN format.');
    if (!isValidPAN(form.pan)) return setError('Invalid PAN format.');
    if (!isValidMobile(form.phone)) return setError('Invalid 10-digit mobile number.');
    setSaving(true);
    try {
      await dispatch(saveCompanySettingsThunk(form)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Settings',
          action: 'Updated',
          details: 'Updated company profile, bag weight, and voucher series settings',
        })
      );
      dispatch(pushToast({ type: 'success', message: 'Company settings saved.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave}>
      <PageHeader
        title="Company & Mill Settings"
        subtitle="GSTIN, bank accounts, voucher prefixes, bag conversion weight, and backup health"
        actions={
          <Button type="submit" icon={LuSave} loading={saving}>
            Save Settings
          </Button>
        }
      />

      {error && <p className="mb-3 text-xs text-danger font-medium">{error}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Company Identity & Tax Registration">
          <div className="space-y-3">
            <Input label="Display / Mill Name" required value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
            <Input label="Legal Entity Name" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="GSTIN" required value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="tabular-nums-slashed" />
              <Input label="PAN" required value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} className="tabular-nums-slashed" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Phone" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <Input
                label="Default Bag Weight (KG)"
                type="number"
                value={form.bagWeightKg}
                onChange={(e) => setForm({ ...form, bagWeightKg: Number(e.target.value) || 50 })}
                helperText="Used when converting Bags to KG"
              />
            </div>
            <Input label="Registered Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Mill Bank Accounts">
            <div className="space-y-2.5">
              {form.banks.map((b) => (
                <div key={b.id} className="rounded-lg border border-border bg-surface-alt/40 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-main">{b.bankName} — {b.branch}</span>
                    {b.isDefault && <Badge status="Active">Primary</Badge>}
                  </div>
                  <p className="text-muted mt-1 tabular-nums-slashed">
                    A/C: {b.accountNumber} • IFSC: {b.ifsc} • UPI: {b.upiId}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Voucher Number Series (FY 2026-27)">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              {Object.entries(form.numberSeries).map(([k, v]) => (
                <div key={k} className="rounded border border-border bg-surface-alt/30 px-2.5 py-2">
                  <span className="text-[11px] text-muted capitalize block">{k}</span>
                  <span className="font-bold tabular-nums-slashed text-main">{v}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Automated Backup Status (UI Demo)" action={<Badge status="Active" icon={LuCircleCheck}>{form.backupStatus.status}</Badge>}>
            <div className="flex items-center gap-3 text-xs">
              <LuDatabase className="h-8 w-8 text-info shrink-0" />
              <div>
                <p className="font-medium text-main">Last Backup: {formatDateTime(form.backupStatus.lastBackupAt)}</p>
                <p className="text-muted">{form.backupStatus.schedule} • Retention: {form.backupStatus.retentionDays} days • Size: {form.backupStatus.storageUsedMb} MB</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </form>
  );
}
