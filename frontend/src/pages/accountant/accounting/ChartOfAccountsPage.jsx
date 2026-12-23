import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import {
  LuPlus,
  LuLandmark,
  LuWallet,
  LuSearch,
  LuPencil,
  LuEye,
  LuBookOpen,
  LuScale,
  LuPower,
  LuPowerOff,
  LuRefreshCw,
} from 'react-icons/lu';
import {
  fetchAccountGroupsThunk,
  fetchAccountsThunk,
  fetchAccountDetailThunk,
  saveAccountThunk,
  fetchTrialBalanceThunk,
  fetchAccountingSettingsThunk,
} from '@/store/slices/accountingSlice';
import { rupeesStringToPaise } from '@/services/accountingService';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { usePermission } from '@/hooks/usePermission';
import { formatINR } from '@/utils/formatters';
import { plainAccountName, plainGroupName } from '@/utils/plainAccounting';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import StatCard from '@/components/shared/StatCard';
import Modal from '@/components/ui/Modal';
import ModalLoader from '@/components/ui/ModalLoader';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import OpeningBalancesModal from '@/components/shared/OpeningBalancesModal';

const EMPTY_LIST = [];

const NATURE_LABELS = {
  ASSET: 'What You Own',
  LIABILITY: 'What You Owe',
  EQUITY: "Owner's Money",
  INCOME: 'Money Earned',
  EXPENSE: 'Costs & Expenses',
};

const EMPTY_FORM = {
  id: null,
  version: null,
  code: '',
  name: '',
  groupId: '',
  controlType: 'NONE',
  allowManualPosting: true,
  isActive: true,
  isSystem: false,
};

export default function ChartOfAccountsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const accountGroups = useSelector((state) => state.accounting.accountGroups) ?? EMPTY_LIST;
  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) ?? EMPTY_LIST;
  const trialBalance = useSelector((state) => state.accounting.trialBalance);
  const loading = useSelector((state) => state.accounting.loading);
  const selectedAccountDetail = useSelector((state) => state.accounting.selectedAccountDetail);
  const statements = useSelector(selectFinancialStatements);

  const [search, setSearch] = useState('');
  const [natureFilter, setNatureFilter] = useState('ALL');
  const [showInactive, setShowInactive] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [manualPostingConfirm, setManualPostingConfirm] = useState(null);
  const [showInactiveConfirm, setShowInactiveConfirm] = useState(null);

  const [openingOpen, setOpeningOpen] = useState(false);

  const loadAll = async () => {
    await Promise.allSettled([
      dispatch(fetchAccountGroupsThunk()),
      dispatch(fetchAccountsThunk({ pageSize: 100 })),
      dispatch(fetchTrialBalanceThunk({})),
      can('accounting.periods.view') ? dispatch(fetchAccountingSettingsThunk()) : Promise.resolve(),
    ]);
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasLiveAccounts = ledgerAccounts.length > 0;

  // Map accountId -> live closing balance from trialBalance API
  const balanceMap = useMemo(() => {
    const map = {};
    (trialBalance?.groups || []).forEach((grp) => {
      (grp.accounts || []).forEach((acc) => {
        map[acc.accountId] = acc;
      });
    });
    return map;
  }, [trialBalance]);

  // Cash & Bank StatCards
  const cashBankCards = useMemo(() => {
    if (hasLiveAccounts) {
      return ledgerAccounts
        .filter((a) => a.isActive !== false && (a.code === '1001' || a.group?.code === 'BANK' || a.companyBankAccountId))
        .map((a) => {
          const tb = balanceMap[a.id];
          const drPaise = tb ? rupeesStringToPaise(tb.closingDebit) : 0;
          const crPaise = tb ? rupeesStringToPaise(tb.closingCredit) : 0;
          return {
            id: a.id,
            code: a.code,
            name: a.name,
            netPaise: drPaise - crPaise,
            isCash: a.code === '1001',
          };
        });
    }
    return statements.trialRows
      .filter((r) => r.subGroup === 'Cash & Bank')
      .map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        netPaise: r.closingDebitPaise - r.closingCreditPaise,
        isCash: r.id === 'acc-cash',
      }));
  }, [hasLiveAccounts, ledgerAccounts, balanceMap, statements.trialRows]);

  // Filtered accounts grouped by account_groups (or dummy fallback)
  const groupedSections = useMemo(() => {
    const q = search.trim().toLowerCase();

    if (!hasLiveAccounts) {
      return Object.entries(NATURE_LABELS).map(([nature, label]) => {
        if (natureFilter !== 'ALL' && natureFilter !== nature) return null;
        const rows = statements.trialRows
          .filter((r) => r.group === label)
          .filter((r) => !q || `${r.code} ${r.name} ${r.subGroup}`.toLowerCase().includes(q));
        return {
          key: nature,
          title: label,
          nature,
          rows: rows.map((r) => ({
            id: r.id,
            code: r.code,
            name: r.name,
            subGroup: r.subGroup,
            controlType: 'NONE',
            isSystem: true,
            isActive: true,
            allowManualPosting: true,
            closingDebitPaise: r.closingDebitPaise,
            closingCreditPaise: r.closingCreditPaise,
            isLive: false,
          })),
        };
      }).filter(Boolean);
    }

    const groupsList = [...accountGroups].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    return groupsList
      .filter((g) => natureFilter === 'ALL' || g.nature === natureFilter)
      .map((grp) => {
        const rows = ledgerAccounts
          .filter((acc) => acc.groupId === grp.id)
          .filter((acc) => showInactive || acc.isActive !== false)
          .filter((acc) => !q || `${acc.code} ${acc.name}`.toLowerCase().includes(q))
          .map((acc) => {
            const tb = balanceMap[acc.id];
            return {
              ...acc,
              subGroup: grp.name,
              closingDebitPaise: tb ? rupeesStringToPaise(tb.closingDebit) : 0,
              closingCreditPaise: tb ? rupeesStringToPaise(tb.closingCredit) : 0,
              isLive: true,
            };
          });
        return {
          key: grp.id,
          title: plainGroupName(grp.code, grp.name),
          nature: grp.nature,
          rows,
        };
      })
      .filter((sec) => sec.rows.length > 0 || !q);
  }, [hasLiveAccounts, accountGroups, ledgerAccounts, balanceMap, search, natureFilter, showInactive, statements.trialRows]);

  const openCreateModal = () => {
    setFormError('');
    setForm({
      ...EMPTY_FORM,
      groupId: accountGroups[0]?.id || '',
    });
    setFormOpen(true);
  };

  const openEditModal = (acc) => {
    setFormError('');
    setForm({
      id: acc.id,
      version: acc.version,
      code: acc.code,
      name: acc.name,
      groupId: acc.groupId || acc.group?.id || '',
      controlType: acc.controlType || 'NONE',
      allowManualPosting: acc.allowManualPosting ?? true,
      isActive: acc.isActive !== false,
      isSystem: Boolean(acc.isSystem),
    });
    setFormOpen(true);
  };

  const handleOpenDetail = async (acc) => {
    if (!acc.isLive) return;
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      await dispatch(fetchAccountDetailThunk(acc.id)).unwrap();
    } catch (err) {
      setDetailOpen(false);
      if (err?.status === 403 || err?.code === 'FORBIDDEN' || /Missing required permission/i.test(err?.message || '')) {
        navigate('/403');
        return;
      }
      dispatch(pushToast({ type: 'error', title: 'Error', message: err.message }));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleToggleActive = async (acc) => {
    try {
      await dispatch(
        saveAccountThunk({
          id: acc.id,
          isActive: !acc.isActive,
          version: acc.version,
        })
      ).unwrap();
      dispatch(
        pushToast({
          type: acc.isActive ? 'info' : 'success',
          title: acc.isActive ? 'Account Deactivated' : 'Account Activated',
          message: acc.isActive
            ? `"${acc.name}" is now inactive — new entries cannot be posted. Check "Show inactive" to view or reactivate it.`
            : `"${acc.name}" is now active and available for posting entries.`,
        })
      );
      dispatch(fetchTrialBalanceThunk({}));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Update failed', message: err.message }));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.code.trim() || !form.name.trim() || !form.groupId) {
      setFormError('Account Code, Name, and Group are required.');
      return;
    }
    setSaving(true);
    try {
      const payload = form.id
        ? {
            id: form.id,
            version: form.version,
            name: form.name.trim(),
            allowManualPosting: form.allowManualPosting,
            isActive: form.isActive,
            ...(!form.isSystem ? { code: form.code.trim(), groupId: form.groupId } : {}),
          }
        : {
            code: form.code.trim(),
            name: form.name.trim(),
            groupId: form.groupId,
            controlType: form.controlType,
            allowManualPosting: form.allowManualPosting,
            isActive: form.isActive,
          };
      await dispatch(saveAccountThunk(payload)).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          message: form.id
            ? `Account "${form.name}" updated.`
            : `Account "${form.name}" added to Chart of Accounts.`,
        })
      );
      setFormOpen(false);
      dispatch(fetchTrialBalanceThunk({}));
    } catch (err) {
      setFormError(err.message || 'Unable to save ledger account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Account List (Cash, Bank & All Accounts)"
        subtitle="Simple list of every account with its current balance"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={loadAll} disabled={loading}>
              Refresh
            </Button>
            {can('accounting.openingbalances.post') && (
              <Button size="sm" variant="secondary" icon={LuScale} onClick={() => setOpeningOpen(true)}>
                Starting Balances
              </Button>
            )}
            {can('accounting.accounts.manage') && (
              <Button size="sm" icon={LuPlus} onClick={openCreateModal}>
                Add Account
              </Button>
            )}
          </div>
        }
      />

      {/* Cash & Bank summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        {cashBankCards.map((cb) => (
          <StatCard
            key={cb.id}
            label={`${cb.code} • ${cb.name}`}
            value={formatINR(cb.netPaise)}
            subtext={cb.isCash ? 'Cash Counter' : 'Bank Account'}
            icon={cb.isCash ? LuWallet : LuLandmark}
            tone="info"
          />
        ))}
      </div>

      {/* Filters */}
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <LuSearch className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by code or account name..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-surface text-xs text-main focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div className="w-44">
            <Select
              value={natureFilter}
              onChange={(e) => setNatureFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Natures' },
                { value: 'ASSET', label: 'Assets' },
                { value: 'LIABILITY', label: 'Liabilities' },
                { value: 'EQUITY', label: 'Equity' },
                { value: 'INCOME', label: 'Income' },
                { value: 'EXPENSE', label: 'Expenses' },
              ]}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactiveConfirm(e.target.checked)}
              className="h-4 w-4 accent-truffle rounded"
            />
            Show inactive
          </label>
        </div>
      </Card>

      {/* Account Groups */}
      <div className="space-y-4">
        {groupedSections.map((sec) => (
          <Card key={sec.key} title={`${sec.title} — ${sec.rows.length} account(s)`}>
            <div className="w-full overflow-x-hidden">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="py-1.5 pr-1.5 text-left w-12">Code</th>
                    <th className="py-1.5 pr-1.5 text-left">Account Name</th>
                    <th className="py-1.5 pr-1.5 text-left">Flags</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Money In / Own (Dr)</th>
                    <th className="py-1.5 px-1.5 text-right whitespace-nowrap">Money Out / Owe (Cr)</th>
                    {hasLiveAccounts && <th className="py-1.5 pl-1.5 text-right w-20 whitespace-nowrap">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {sec.rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasLiveAccounts ? 6 : 5} className="py-3 text-center text-muted">
                        No accounts in this group match your filter.
                      </td>
                    </tr>
                  ) : (
                    sec.rows.map((r) => (
                      <tr key={r.id} className={r.isActive === false ? 'opacity-60' : 'hover:bg-surface-alt/30'}>
                        <td className="py-2 pr-1.5 tabular-nums-slashed font-medium text-muted">{r.code}</td>
                        <td className="py-2 pr-1.5 font-medium text-main max-w-[125px] xl:max-w-[200px] 2xl:max-w-[280px]">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(r)}
                            title={`${plainAccountName(r.code, r.name)} (${r.name})`}
                            className={`text-left block w-full truncate ${r.isLive ? 'hover:text-accent hover:underline cursor-pointer' : ''}`}
                          >
                            {plainAccountName(r.code, r.name)}
                          </button>
                        </td>
                        <td className="py-2 pr-2">
                          <div className="flex flex-wrap gap-1">
                            {r.isSystem && <Badge variant="info">Built-in</Badge>}
                            {r.controlType && r.controlType !== 'NONE' && (
                              <Badge variant="success">
                                {r.controlType === 'DEBTORS'
                                  ? 'Customers'
                                  : r.controlType === 'CREDITORS'
                                    ? 'Vendors'
                                    : r.controlType}
                              </Badge>
                            )}
                            {r.allowManualPosting === false && (
                              <Badge variant="warning">Auto Only</Badge>
                            )}
                            {r.isActive === false && <Badge variant="danger">Inactive</Badge>}
                          </div>
                        </td>
                        <td className="py-2 px-1.5 text-right tabular-nums-slashed whitespace-nowrap">
                          {r.closingDebitPaise ? formatINR(r.closingDebitPaise) : '—'}
                        </td>
                        <td className="py-2 px-1.5 text-right tabular-nums-slashed whitespace-nowrap">
                          {r.closingCreditPaise ? formatINR(r.closingCreditPaise) : '—'}
                        </td>
                        {hasLiveAccounts && (
                          <td className="py-2 pl-1.5 text-right">
                            <div className="inline-flex items-center justify-end gap-0.5">
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(r)}
                                className="p-1 text-muted hover:text-main cursor-pointer"
                                title="Inspect Account & Balance"
                              >
                                <LuEye className="h-3.5 w-3.5" />
                              </button>
                              {can('accounting.reports.view') && (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/accounting/ledgers?accountId=${r.id}`)}
                                  className="p-1 text-muted hover:text-accent cursor-pointer"
                                  title="Open General Ledger"
                                >
                                  <LuBookOpen className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {can('accounting.accounts.manage') && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(r)}
                                    className="p-1 text-muted hover:text-main cursor-pointer"
                                    title="Edit Account"
                                  >
                                    <LuPencil className="h-3.5 w-3.5" />
                                  </button>
                                  {!r.isSystem && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleActive(r)}
                                      className={`p-1 cursor-pointer ${
                                        r.isActive ? 'text-muted hover:text-danger' : 'text-success hover:text-main'
                                      }`}
                                      title={r.isActive ? 'Deactivate Account' : 'Activate Account'}
                                    >
                                      {r.isActive ? (
                                        <LuPowerOff className="h-3.5 w-3.5" />
                                      ) : (
                                        <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#388E3C] opacity-60" />
                                          <LuPower className="relative h-3.5 w-3.5 text-[#2E7D32]" />
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>

      {/* Create / Edit Account Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.id ? `Edit Account · ${form.code}` : 'Add Custom Ledger Account'}
        size="sm"
      >
        <form onSubmit={handleSave} className="space-y-3">
          {formError && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Account Code"
              value={form.code}
              onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
              disabled={Boolean(form.id && form.isSystem)}
              placeholder="e.g. 6010"
              required
            />
            <div className="col-span-2">
              <Input
                label="Account Name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Diesel & Generator Fuel"
                required
              />
            </div>
          </div>
          <Select
            label="Account Group"
            value={form.groupId}
            disabled={Boolean(form.id && form.isSystem)}
            onChange={(e) => setForm((p) => ({ ...p, groupId: e.target.value }))}
            options={accountGroups.map((g) => ({
              value: g.id,
              label: `${g.code} · ${g.name} (${g.nature})`,
            }))}
          />
          {!form.id && (
            <Select
              label="Control Type"
              value={form.controlType}
              onChange={(e) => setForm((p) => ({ ...p, controlType: e.target.value }))}
              options={[
                { value: 'NONE', label: 'Normal Ledger (No Party Required)' },
                { value: 'DEBTORS', label: 'Debtors Control (Customer Party Required)' },
                { value: 'CREDITORS', label: 'Creditors Control (Vendor Party Required)' },
              ]}
            />
          )}
          <label className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-alt/40 px-3 py-2 text-xs cursor-pointer">
            <span className="text-main font-medium">Allow Manual Journal Posting</span>
            <input
              type="checkbox"
              checked={form.allowManualPosting}
              onChange={(e) => setManualPostingConfirm(e.target.checked)}
              className="h-4 w-4 accent-truffle"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : form.id ? 'Update Account' : 'Save Account'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Account Detail & Live Balance Modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={
          selectedAccountDetail
            ? `${selectedAccountDetail.code} — ${selectedAccountDetail.name}`
            : 'Account Details'
        }
        size="md"
      >
        {detailLoading || !selectedAccountDetail ? (
          <ModalLoader title="Fetching account details..." subtitle="Loading live account balance & summary" />
        ) : (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-border bg-surface-alt/40 p-3">
                <p className="text-muted">Total Debit</p>
                <p className="text-base font-bold text-main num mt-0.5">
                  {formatINR(rupeesStringToPaise(selectedAccountDetail.totalDebit))}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-alt/40 p-3">
                <p className="text-muted">Total Credit</p>
                <p className="text-base font-bold text-main num mt-0.5">
                  {formatINR(rupeesStringToPaise(selectedAccountDetail.totalCredit))}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-alt/60 p-3">
                <p className="text-muted">Current Net Balance</p>
                <p className="text-base font-bold text-main num mt-0.5">
                  {formatINR(rupeesStringToPaise(selectedAccountDetail.currentBalance?.amount))}{' '}
                  <Badge tone="info">{selectedAccountDetail.currentBalance?.side}</Badge>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border p-3">
              <div>
                <span className="text-muted block">Group & Nature</span>
                <span className="font-semibold text-main">
                  {selectedAccountDetail.group?.name} ({selectedAccountDetail.group?.nature})
                </span>
              </div>
              <div>
                <span className="text-muted block">Normal Balance Side</span>
                <span className="font-semibold text-main">{selectedAccountDetail.normalSide}</span>
              </div>
              <div>
                <span className="text-muted block">Control Type</span>
                <span className="font-semibold text-main">{selectedAccountDetail.controlType}</span>
              </div>
              <div>
                <span className="text-muted block">Manual JV Posting</span>
                <span className="font-semibold text-main">
                  {selectedAccountDetail.allowManualPosting ? 'Allowed' : 'Restricted (Control / System)'}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              {can('accounting.reports.view') && (
                <Button
                  type="button"
                  variant="secondary"
                  icon={LuBookOpen}
                  onClick={() => {
                    setDetailOpen(false);
                    navigate(`/accounting/ledgers?accountId=${selectedAccountDetail.id}`);
                  }}
                >
                  Open General Ledger
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={() => setDetailOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={manualPostingConfirm !== null}
        onClose={() => setManualPostingConfirm(null)}
        title={manualPostingConfirm ? 'Enable Manual Journal Posting?' : 'Restrict Manual Journal Posting?'}
        size="sm"
      >
        <div className="space-y-3 text-xs">
          <p className="text-main">
            {manualPostingConfirm
              ? 'You are about to allow manual Journal & Contra entries on this account.'
              : 'You are about to restrict manual Journal & Contra entries on this account (No Manual JV).'}
          </p>
          <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 space-y-1.5 text-main">
            <p>
              <strong>When ON (Checked):</strong> This account will appear in the <strong>Journal &amp; Contra</strong> dropdown, allowing users to post manual Debit/Credit entries (e.g., <em>Cash in Hand, Electricity, Diesel &amp; Fuel</em>).
            </p>
            <p>
              <strong>When OFF (Unchecked — No Manual JV):</strong> This account will be hidden from manual Journal/Contra dropdowns and can only be updated automatically by system vouchers like Purchase, Sales, or GST (e.g., <em>Stock in Hand, GST Input CGST/SGST</em>).
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setManualPostingConfirm(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={manualPostingConfirm ? 'primary' : 'danger'}
              onClick={() => {
                setForm((p) => ({ ...p, allowManualPosting: Boolean(manualPostingConfirm) }));
                setManualPostingConfirm(null);
              }}
            >
              {manualPostingConfirm ? 'Confirm Enable' : 'Confirm Restrict'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showInactiveConfirm !== null}
        onClose={() => setShowInactiveConfirm(null)}
        title={showInactiveConfirm ? 'Show Inactive Accounts?' : 'Hide Inactive Accounts?'}
        size="sm"
      >
        <div className="space-y-3 text-xs">
          <p className="text-main">
            {showInactiveConfirm
              ? 'Deactivated accounts will now be shown in the table.'
              : 'Deactivated accounts will be hidden from the table.'}
          </p>
          <div className="rounded-lg border border-sky-300 bg-sky-50/80 p-2.5 space-y-1.5 text-main">
            <p>
              <strong>When Checked (ON):</strong> Previously deactivated accounts become visible so you can view their past ledger history or click the <strong>Activate</strong> icon to re-enable them.
            </p>
            <p>
              <strong>When Unchecked (OFF — Default):</strong> Only active accounts are displayed in the list while deactivated accounts stay hidden.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setShowInactiveConfirm(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShowInactive(Boolean(showInactiveConfirm));
                setShowInactiveConfirm(null);
              }}
            >
              {showInactiveConfirm ? 'Show Inactive' : 'Hide Inactive'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Opening Balances Preview & Post Modal */}
      {openingOpen && (
        <OpeningBalancesModal open={openingOpen} onClose={() => setOpeningOpen(false)} />
      )}
    </div>
  );
}
