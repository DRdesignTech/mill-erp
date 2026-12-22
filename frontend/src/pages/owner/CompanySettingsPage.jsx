import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuRefreshCw, LuCircleAlert, LuShieldCheck, LuShieldAlert } from 'react-icons/lu';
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
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import CompanyBankAccountsCard from '@/components/shared/CompanyBankAccountsCard';
import AccountingPeriodsCard from '@/components/shared/AccountingPeriodsCard';
import {
  fetchPaymentModeRulesThunk,
  updatePaymentModeRulesThunk,
  fetchFinanceCompanyProfileThunk,
  updateFinanceCompanyProfileThunk,
  runOverdueCheckThunk,
} from '@/store/thunks/salesFinanceThunks';
import Select from '@/components/ui/Select';

export default function CompanySettingsPage() {
  const dispatch = useDispatch();
  const { can, isOwner } = usePermission();
  const settings = useSelector((state) => state.admin.companySettings);
  const settingsLoading = useSelector((state) => state.admin.settingsLoading);
  const settingsError = useSelector((state) => state.admin.settingsError);
  const settingsSaving = useSelector((state) => state.admin.settingsSaving);
  const paymentModeRules = useSelector((state) => state.salesFinance.paymentModeRules);
  const financeProfile = useSelector((state) => state.salesFinance.companyProfile);

  const [rulesDraft, setRulesDraft] = useState(null);
  const [gstSchemeDraft, setGstSchemeDraft] = useState(null);
  const [termsDraft, setTermsDraft] = useState(null);
  const [financeSaving, setFinanceSaving] = useState(false);

  const [companyDraft, setCompanyDraft] = useState(null);
  const [opsDraft, setOpsDraft] = useState(null);
  const [importDraft, setImportDraft] = useState(null);
  const [pickupsDraft, setPickupsDraft] = useState(null);
  const [inventoryDraft, setInventoryDraft] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState([]);
  const [superAdminConfirmOpen, setSuperAdminConfirmOpen] = useState(false);
  const [superAdminSaving, setSuperAdminSaving] = useState(false);

  useEffect(() => {
    dispatch(fetchCompanySettingsThunk());
    if (can('finance.settings.manage') || can('receipts.view') || can('payments.view')) {
      dispatch(fetchPaymentModeRulesThunk());
    }
    if (can('finance.settings.manage') || can('admin.settings')) {
      dispatch(fetchFinanceCompanyProfileThunk());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const superAdminOnlyMode = Boolean(operations?.superAdminOnlyMode);

  const handleToggleSuperAdminOnlyMode = async () => {
    if (!operations) return;
    const nextValue = !superAdminOnlyMode;
    setSuperAdminSaving(true);
    setError('');
    try {
      await dispatch(
        saveCompanySettingsThunk({
          operations: {
            ...operations,
            superAdminOnlyMode: nextValue,
          },
          versions: settings?.versions,
        })
      ).unwrap();
      setOpsDraft(null);
      setSuperAdminConfirmOpen(false);
      dispatch(
        pushToast({
          type: 'success',
          message: nextValue
            ? 'Super Admin Only Mode enabled. All permissions and self-approval are now restricted to Super Admin.'
            : 'Role-Based Access restored. Users can act according to their assigned roles again.',
        })
      );
    } catch (apiErr) {
      const msg = apiErr?.message || 'Failed to update Super Admin Only Mode.';
      setError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
    } finally {
      setSuperAdminSaving(false);
    }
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
          {isOwner && (
            <Card
              className={`lg:col-span-2 border ${
                superAdminOnlyMode
                  ? 'border-warning/50 bg-warning-soft/40'
                  : 'border-border bg-surface'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      superAdminOnlyMode
                        ? 'bg-warning/20 text-warning'
                        : 'bg-surface-alt text-muted'
                    }`}
                  >
                    {superAdminOnlyMode ? (
                      <LuShieldAlert className="h-5 w-5" />
                    ) : (
                      <LuShieldCheck className="h-5 w-5" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-main">
                        Super Admin Only Mode
                      </h3>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          superAdminOnlyMode
                            ? 'bg-warning/20 text-warning border border-warning/40'
                            : 'bg-surface-alt text-muted border border-border'
                        }`}
                      >
                        {superAdminOnlyMode ? 'Active — Super Admin Only' : 'Normal Role-Based Mode'}
                      </span>
                    </div>
                    <p className="text-xs text-muted leading-relaxed">
                      Move all permissions and master handling exclusively to{' '}
                      <strong className="text-main">Super Admin / Owner</strong>. When enabled,
                      other roles are blocked from protected actions and the Super Admin can upload,
                      process, and <strong className="text-main">self-approve</strong> Excel
                      purchase imports directly to <strong className="text-main">Approved</strong>{' '}
                      status with no other user approval required.
                    </p>
                  </div>
                </div>
                <div className="shrink-0">
                  <Button
                    type="button"
                    variant={superAdminOnlyMode ? 'outline' : 'primary'}
                    icon={superAdminOnlyMode ? LuShieldCheck : LuShieldAlert}
                    loading={superAdminSaving}
                    onClick={() => setSuperAdminConfirmOpen(true)}
                  >
                    {superAdminOnlyMode
                      ? 'Restore Role-Based Access'
                      : 'Move All Access to Super Admin Only'}
                  </Button>
                </div>
              </div>
            </Card>
          )}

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
                  onChange={(e) => updateOpsField('makerCheckerEnabled', e.target.checked)}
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

      {(can('finance.settings.manage') || can('admin.settings')) && (
        <Card
          title="Finance, GST Profile & Payment Mode Reference Rules"
          subtitle="Configure payment mode RRN/UTR requirements, GST scheme, invoice footer terms, and trigger overdue scans"
          action={
            <Button
              size="xs"
              variant="outline"
              onClick={() => dispatch(runOverdueCheckThunk())}
            >
              Run Overdue Check Now
            </Button>
          }
        >
          <div className="space-y-4 text-xs">
            {financeProfile && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <Select
                  label="GST Scheme"
                  value={gstSchemeDraft ?? financeProfile.gstScheme ?? 'REGULAR'}
                  onChange={(e) => setGstSchemeDraft(e.target.value)}
                  options={[
                    { value: 'REGULAR', label: 'Regular' },
                    { value: 'COMPOSITION', label: 'Composition' },
                    { value: 'UNREGISTERED', label: 'Unregistered' },
                  ]}
                />
                <Input
                  label="Invoice Terms & Conditions"
                  value={termsDraft ?? financeProfile.termsAndConditions ?? ''}
                  onChange={(e) => setTermsDraft(e.target.value)}
                  containerClassName="sm:col-span-2"
                />
              </div>
            )}

            {(rulesDraft || paymentModeRules || []).length > 0 && (
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-alt border-b border-border">
                    <tr>
                      <th className="p-2 text-left">Payment Mode</th>
                      <th className="p-2 text-left">Transaction ID</th>
                      <th className="p-2 text-left">RRN</th>
                      <th className="p-2 text-left">UTR</th>
                      <th className="p-2 text-left">Instrument #</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {(rulesDraft || paymentModeRules).map((rule, idx) => (
                      <tr key={rule.mode}>
                        <td className="p-2 font-semibold">{rule.mode}</td>
                        {['transactionIdRule', 'rrnRule', 'utrRule', 'instrumentNumberRule'].map((field) => (
                          <td key={field} className="p-1.5">
                            <select
                              value={rule[field] || 'OPTIONAL'}
                              disabled={!can('finance.settings.manage')}
                              onChange={(e) => {
                                const next = (rulesDraft || paymentModeRules).map((r, i) =>
                                  i === idx ? { ...r, [field]: e.target.value } : r
                                );
                                setRulesDraft(next);
                              }}
                              className="rounded border border-border bg-surface px-2 py-1 text-xs"
                            >
                              <option value="OPTIONAL">Optional</option>
                              <option value="RECOMMENDED">Recommended</option>
                              <option value="REQUIRED">Required</option>
                            </select>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {can('finance.settings.manage') && (
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  loading={financeSaving}
                  onClick={async () => {
                    setFinanceSaving(true);
                    try {
                      if (rulesDraft) {
                        await dispatch(updatePaymentModeRulesThunk(rulesDraft)).unwrap();
                        setRulesDraft(null);
                      }
                      if (gstSchemeDraft !== null || termsDraft !== null) {
                        await dispatch(
                          updateFinanceCompanyProfileThunk({
                            ...(gstSchemeDraft ? { gstScheme: gstSchemeDraft } : {}),
                            ...(termsDraft !== null ? { termsAndConditions: termsDraft } : {}),
                            version: financeProfile?.version,
                          })
                        ).unwrap();
                        setGstSchemeDraft(null);
                        setTermsDraft(null);
                      }
                    } finally {
                      setFinanceSaving(false);
                    }
                  }}
                >
                  Save Finance Rules
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={superAdminConfirmOpen}
        onClose={() => !superAdminSaving && setSuperAdminConfirmOpen(false)}
        onConfirm={handleToggleSuperAdminOnlyMode}
        loading={superAdminSaving}
        title={
          superAdminOnlyMode
            ? 'Restore Role-Based Access?'
            : 'Enable Super Admin Only Mode?'
        }
        message={
          superAdminOnlyMode
            ? 'This will restore normal role-based permissions for all users and re-enable standard maker-checker approval rules.'
            : 'This will immediately restrict all protected permissions and master handling to Super Admin / Owner only. Super Admin will also be able to process and self-approve uploaded Excel purchase files directly to Approved status without needing another user’s approval. You can restore normal role-based access anytime.'
        }
        confirmLabel={
          superAdminOnlyMode
            ? 'Restore Role-Based Access'
            : 'Enable Super Admin Only'
        }
        confirmVariant={superAdminOnlyMode ? 'primary' : 'warning'}
      />
    </div>
  );
}