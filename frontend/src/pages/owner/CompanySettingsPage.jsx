import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuRefreshCw, LuCircleAlert } from 'react-icons/lu';
import {
  fetchCompanySettingsThunk,
  saveCompanySettingsThunk,
} from '@/store/slices/adminSlice';
import { adminService } from '@/services/adminService';
import { pushToast } from '@/store/actions';
import { isValidGSTIN, isValidPAN, isValidMobile } from '@/utils/validators';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import CompanyBankAccountsCard from '@/components/shared/CompanyBankAccountsCard';
import AccountingPeriodsCard from '@/components/shared/AccountingPeriodsCard';

export default function CompanySettingsPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const settings = useSelector((state) => state.admin.companySettings);
  const settingsLoading = useSelector((state) => state.admin.settingsLoading);
  const settingsError = useSelector((state) => state.admin.settingsError);
  const settingsSaving = useSelector((state) => state.admin.settingsSaving);
  const [makerCheckerWarnOpen, setMakerCheckerWarnOpen] = useState(false);

  const [companyDraft, setCompanyDraft] = useState(null);
  const [opsDraft, setOpsDraft] = useState(null);
  const [importDraft, setImportDraft] = useState(null);
  const [pickupsDraft, setPickupsDraft] = useState(null);
  const [inventoryDraft, setInventoryDraft] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState([]);

  useEffect(() => {
    dispatch(fetchCompanySettingsThunk());
  }, [dispatch]);

  const company = companyDraft || settings?.company || null;
  const operations = opsDraft || settings?.operations || null;
  const importConfig = importDraft || settings?.import || {};
  const pickupsConfig = pickupsDraft || settings?.pickups || {};
  const inventoryConfig = inventoryDraft || settings?.inventory || {};

  const getFieldErr = (field) =>
    fieldErrors.find((f) => f.field === field || f.field?.endsWith(`.${field}`))?.message || '';

  const updateCompanyField = (key, value) => {
    setCompanyDraft({ ...(company || {}), [key]: value });
  };

  const updateOpsField = (key, value) => {
    setOpsDraft({ ...(operations || {}), [key]: value });
  };

  const updateImportField = (key, value) => {
    setImportDraft({ ...(importConfig || {}), [key]: value });
  };

  const updatePickupsField = (key, value) => {
    setPickupsDraft({ ...(pickupsConfig || {}), [key]: value });
  };

  const updateInventoryField = (key, value) => {
    setInventoryDraft({ ...(inventoryConfig || {}), [key]: value });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!company || !operations) return;
    setError('');
    setFieldErrors([]);

    if (company.gstin && !isValidGSTIN(company.gstin)) {
      return setError('Invalid GSTIN format.');
    }
    if (company.pan && !isValidPAN(company.pan)) {
      return setError('Invalid PAN format.');
    }
    if (company.phone && !isValidMobile(company.phone)) {
      return setError('Invalid 10-digit mobile number.');
    }

    try {
      await dispatch(
        saveCompanySettingsThunk({
          company,
          operations,
          ...(importDraft ? { import: importDraft } : {}),
          ...(pickupsDraft ? { pickups: pickupsDraft } : {}),
          ...(inventoryDraft ? { inventory: inventoryDraft } : {}),
          versions: settings?.versions,
        }),
      ).unwrap();
      setCompanyDraft(null);
      setOpsDraft(null);
      setImportDraft(null);
      setPickupsDraft(null);
      setInventoryDraft(null);
      dispatch(pushToast({ type: 'success', message: 'Company settings saved.' }));
    } catch (apiErr) {
      const msg = apiErr?.message || 'Failed to save company settings.';
      setError(msg);
      setFieldErrors(apiErr?.fields || []);
      dispatch(pushToast({ type: 'error', message: msg }));
    }
  };

  return (
    <div>
      <form onSubmit={handleSave}>
      <PageHeader
        title="Company & Mill Settings"
        subtitle="Manage company identity, tax registration, and mill operations configuration"
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                try {
                  const [live, ready] = await Promise.all([
                    adminService.checkHealth(),
                    adminService.checkHealthReady(),
                  ]);
                  dispatch(
                    pushToast({
                      type: 'success',
                      message: `API: ${live?.status || 'ok'} • DB: ${ready?.status || 'ready'}`,
                    })
                  );
                } catch (err) {
                  dispatch(pushToast({ type: 'error', message: err?.message || 'Health check failed.' }));
                }
              }}
            >
              System Health
            </Button>
            <Button
              type="button"
              variant="outline"
              icon={LuRefreshCw}
              onClick={() => {
                setCompanyDraft(null);
                setOpsDraft(null);
                setImportDraft(null);
                setError('');
                setFieldErrors([]);
                dispatch(fetchCompanySettingsThunk());
              }}
              disabled={settingsLoading}
            >
              Refresh
            </Button>
            <Button
              type="submit"
              icon={LuSave}
              loading={settingsSaving}
              disabled={!company || !operations || settingsLoading}
            >
              Save Settings
            </Button>
          </div>
        }
      />

      {(settingsError || error) && (
        <div
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>{error || settingsError}</span>
          </div>
          {settingsError && (
            <Button size="xs" variant="outline" onClick={() => dispatch(fetchCompanySettingsThunk())}>
              Retry
            </Button>
          )}
        </div>
      )}

      {settingsLoading && !company ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-muted">
          Loading company settings...
        </div>
      ) : !company || !operations ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-muted">
          Company settings unavailable.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Company Identity & Tax Registration">
            <div className="space-y-3">
              <Input
                label="Display / Mill Name"
                required
                value={company.companyName || ''}
                onChange={(e) => updateCompanyField('companyName', e.target.value)}
                error={getFieldErr('companyName')}
              />
              <Input
                label="Legal Entity Name"
                value={company.legalName || ''}
                onChange={(e) => updateCompanyField('legalName', e.target.value)}
                error={getFieldErr('legalName')}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="GSTIN"
                  required
                  value={company.gstin || ''}
                  onChange={(e) => updateCompanyField('gstin', e.target.value.toUpperCase())}
                  className="tabular-nums-slashed"
                  error={getFieldErr('gstin')}
                />
                <Input
                  label="PAN"
                  required
                  value={company.pan || ''}
                  onChange={(e) => updateCompanyField('pan', e.target.value.toUpperCase())}
                  className="tabular-nums-slashed"
                  error={getFieldErr('pan')}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Phone"
                  required
                  value={company.phone || ''}
                  onChange={(e) => updateCompanyField('phone', e.target.value)}
                  error={getFieldErr('phone')}
                />
                <Input
                  label="Email"
                  type="email"
                  value={company.email || ''}
                  onChange={(e) => updateCompanyField('email', e.target.value)}
                  error={getFieldErr('email')}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="State"
                  value={company.state || ''}
                  onChange={(e) => updateCompanyField('state', e.target.value)}
                  error={getFieldErr('state')}
                />
                <Input
                  label="State Code"
                  value={company.stateCode || ''}
                  onChange={(e) => updateCompanyField('stateCode', e.target.value)}
                  error={getFieldErr('stateCode')}
                />
              </div>
              <Input
                label="Registered Address"
                value={company.address || ''}
                onChange={(e) => updateCompanyField('address', e.target.value)}
                error={getFieldErr('address')}
              />
            </div>
          </Card>

          <Card title="Operations Configuration">
            <div className="space-y-3">
              <Input
                label="Default Bag Weight (KG)"
                type="number"
                value={operations.bagWeightKg ?? 50}
                onChange={(e) => updateOpsField('bagWeightKg', Number(e.target.value) || 50)}
                helperText="Used when converting Bags to KG"
                error={getFieldErr('bagWeightKg')}
              />
              <Input
                label="Financial Year Start Month (1-12)"
                type="number"
                min={1}
                max={12}
                value={operations.financialYearStartMonth ?? 4}
                onChange={(e) =>
                  updateOpsField('financialYearStartMonth', Number(e.target.value) || 4)
                }
                helperText="4 = April (standard Indian FY)"
                error={getFieldErr('financialYearStartMonth')}
              />
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/50 p-3 text-xs cursor-pointer">
                <div>
                  <span className="font-semibold text-main block">Maker-Checker Approvals</span>
                  <span className="text-muted">
                    Require secondary approval for sensitive transactions
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(operations.makerCheckerEnabled)}
                  onChange={(e) => {
                    if (!e.target.checked) {
                      setMakerCheckerWarnOpen(true);
                      return;
                    }
                    updateOpsField('makerCheckerEnabled', true);
                  }}
                  className="h-4 w-4 accent-truffle cursor-pointer"
                />
              </label>
            </div>
          </Card>

          <Card title="Excel Import Automation Limits & Behaviour" className="lg:col-span-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Input
                label="Max File Size (MB)"
                type="number"
                value={importConfig.maxFileMb ?? 10}
                onChange={(e) => updateImportField('maxFileMb', Number(e.target.value) || 10)}
              />
              <Input
                label="Max Files / Upload"
                type="number"
                value={importConfig.maxFilesPerUpload ?? 10}
                onChange={(e) => updateImportField('maxFilesPerUpload', Number(e.target.value) || 10)}
              />
              <Input
                label="Max Rows / File"
                type="number"
                value={importConfig.maxRowsPerFile ?? 10000}
                onChange={(e) => updateImportField('maxRowsPerFile', Number(e.target.value) || 10000)}
              />
              <Input
                label="Tolerance (₹)"
                type="number"
                step="0.01"
                value={importConfig.calculationToleranceRupees ?? 1}
                onChange={(e) => updateImportField('calculationToleranceRupees', Number(e.target.value) || 1)}
              />
            </div>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-border bg-surface-alt/50 p-3">
                <div>
                  <span className="font-semibold text-main block">After Group Approval</span>
                  <span className="text-muted">SUBMIT creates &amp; submits for M3 approval; DRAFT saves draft</span>
                </div>
                <select
                  value={importConfig.afterApprove || 'SUBMIT'}
                  onChange={(e) => updateImportField('afterApprove', e.target.value)}
                  className="h-8 rounded border border-border bg-surface px-2 text-xs text-main"
                >
                  <option value="SUBMIT">Submit for Approval</option>
                  <option value="DRAFT">Keep as Draft</option>
                </select>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/50 p-3 cursor-pointer">
                <div>
                  <span className="font-semibold text-main block">Different Approver Required</span>
                  <span className="text-muted">Prevent uploader from approving their own Excel batch</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(importConfig.requireDifferentApprover)}
                  onChange={(e) => updateImportField('requireDifferentApprover', e.target.checked)}
                  className="h-4 w-4 accent-truffle cursor-pointer"
                />
              </label>
            </div>
          </Card>

          <Card title="Pickup & Inventory Rules" className="lg:col-span-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Input
                label="Variance Flag (%)"
                type="number"
                step="0.1"
                value={pickupsConfig.varianceFlagPercent ?? 2}
                onChange={(e) => updatePickupsField('varianceFlagPercent', Number(e.target.value) || 0)}
              />
              <Input
                label="Variance Flag (KG)"
                type="number"
                value={pickupsConfig.varianceFlagKg ?? 100}
                onChange={(e) => updatePickupsField('varianceFlagKg', Number(e.target.value) || 0)}
              />
              <Input
                label="Weighbridge Tolerance (KG)"
                type="number"
                value={pickupsConfig.weighbridgeToleranceKg ?? 25}
                onChange={(e) => updatePickupsField('weighbridgeToleranceKg', Number(e.target.value) || 0)}
              />
              <Input
                label="Overdue After (Days)"
                type="number"
                value={pickupsConfig.overdueAfterDays ?? 2}
                onChange={(e) => updatePickupsField('overdueAfterDays', Number(e.target.value) || 0)}
              />
            </div>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/50 p-3 cursor-pointer">
                <div>
                  <span className="font-semibold text-main block">Single Active Pickup / Vehicle</span>
                  <span className="text-muted">Block vehicle double-booking while active</span>
                </div>
                <input
                  type="checkbox"
                  checked={pickupsConfig.enforceVehicleSingleActive !== false}
                  onChange={(e) => updatePickupsField('enforceVehicleSingleActive', e.target.checked)}
                  className="h-4 w-4 accent-truffle cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/50 p-3 cursor-pointer">
                <div>
                  <span className="font-semibold text-main block">Inventory Tracking Enabled</span>
                  <span className="text-muted">Post stock movements on pickup delivery &amp; returns</span>
                </div>
                <input
                  type="checkbox"
                  checked={inventoryConfig.enabled !== false}
                  onChange={(e) => updateInventoryField('enabled', e.target.checked)}
                  className="h-4 w-4 accent-truffle cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-alt/50 p-3 cursor-pointer">
                <div>
                  <span className="font-semibold text-main block">Allow Negative Stock (Owner)</span>
                  <span className="text-muted">Permit dispatches/reversals below zero balance</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(inventoryConfig.allowNegativeStock)}
                  onChange={(e) => updateInventoryField('allowNegativeStock', e.target.checked)}
                  className="h-4 w-4 accent-truffle cursor-pointer"
                />
              </label>
            </div>
          </Card>
        </div>
      )}
      </form>

      {can('bank.view') && (
        <CompanyBankAccountsCard canEdit={can('bank.create')} />
      )}

      {can('accounting.periods.view') && (
        <AccountingPeriodsCard canManage={can('accounting.periods.manage')} />
      )}

      <Modal
        open={makerCheckerWarnOpen}
        onClose={() => setMakerCheckerWarnOpen(false)}
        title="Disable Maker-Checker Approvals?"
        size="sm"
      >
        <div className="space-y-3 text-xs">
          <p className="text-main">
            Are you sure you want to turn <strong>OFF</strong> Maker-Checker Approvals?
          </p>
          <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 space-y-1.5 text-main">
            <p>
              <strong>When ON:</strong> If an Accountant creates a ₹5,00,000 vendor payment (<em>Maker</em>), it will not be finalized immediately — the Owner or Manager must <strong>Approve</strong> (<em>Checker</em>) it first, preventing errors or fraud.
            </p>
            <p>
              <strong>When OFF:</strong> Sensitive entries (payments, receipts, purchases) will be <strong>auto-approved and posted immediately</strong> upon creation without secondary review.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setMakerCheckerWarnOpen(false)}>
              Keep Enabled
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                updateOpsField('makerCheckerEnabled', false);
                setMakerCheckerWarnOpen(false);
              }}
            >
              Disable Anyway
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
