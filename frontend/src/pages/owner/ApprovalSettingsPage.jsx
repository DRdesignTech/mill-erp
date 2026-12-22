import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuTrash2, LuArrowRight, LuRefreshCw, LuCheck, LuShieldCheck } from 'react-icons/lu';
import { fetchRolesAndPermissionsThunk } from '@/store/slices/adminSlice';
import {
  fetchApprovalPoliciesThunk,
  saveApprovalPolicyThunk,
  deleteApprovalPolicyThunk,
} from '@/store/thunks/approvalThunks';
import { insightService } from '@/services/insightService';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const DOCUMENT_TYPE_LABELS = {
  PURCHASE: 'Purchase Bill',
  PURCHASE_RETURN: 'Purchase Return',
  STOCK_ADJUSTMENT: 'Stock Adjustment',
  SALES_INVOICE: 'Sales Invoice',
  SALES_RETURN: 'Sales Return',
  CREDIT_NOTE: 'Credit Note',
  RECEIPT: 'Customer Receipt',
  PAYMENT: 'Vendor Payment',
  EXPENSE: 'Business Expense',
};

const DOCUMENT_TYPE_BADGE_CLASS = {
  PURCHASE: 'bg-blue/10 text-blue border-blue/25',
  PURCHASE_RETURN: 'bg-warning/15 text-warning border-warning/30',
  STOCK_ADJUSTMENT: 'bg-truffle/10 text-truffle border-truffle/25',
  SALES_INVOICE: 'bg-success/10 text-success border-success/25',
  SALES_RETURN: 'bg-danger/10 text-danger border-danger/25',
  CREDIT_NOTE: 'bg-danger/10 text-danger border-danger/25',
  RECEIPT: 'bg-success/10 text-success border-success/25',
  PAYMENT: 'bg-blue/10 text-blue border-blue/25',
  EXPENSE: 'bg-warning/15 text-warning border-warning/30',
};

const ROLE_FRIENDLY_LABELS = {
  OW: 'Owner / Super Admin',
  AC: 'Accountant',
  PM: 'Purchase Manager',
  PE: 'Purchase Executive',
  SM: 'Store Manager',
  SE: 'Sales Executive',
};

const ENTITY_TYPES = Object.keys(DOCUMENT_TYPE_LABELS);

function getDocumentLabel(type) {
  return DOCUMENT_TYPE_LABELS[type] || String(type || 'Document').replace(/_/g, ' ');
}

function getRoleLabel(code, fallbackName) {
  return fallbackName || ROLE_FRIENDLY_LABELS[code] || code || 'Approver';
}

function formatRupees(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return `₹${value}`;
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatAmountRange(minAmount, maxAmount) {
  const min = Number(minAmount || 0);
  if (maxAmount === null || maxAmount === undefined || maxAmount === '') {
    return min > 0 ? `Above ${formatRupees(min)}` : 'Any amount';
  }
  return `${formatRupees(min)} to ${formatRupees(maxAmount)}`;
}

function formatOrderNote(priority) {
  const p = Number(priority);
  if (!Number.isFinite(p)) return '';
  if (p <= 10) return 'Checked first';
  if (p <= 20) return 'Checked second';
  return `Order #${p}`;
}

export default function ApprovalSettingsPage() {
  const dispatch = useDispatch();
  const policies = useSelector((state) => state.approvals.policies);
  const loading = useSelector((state) => state.approvals.policiesLoading);
  const saving = useSelector((state) => state.approvals.saving);
  const roles = useSelector((state) => state.admin.roles);

  const [selectedType, setSelectedType] = useState('PURCHASE');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [policyGaps, setPolicyGaps] = useState([]);
  const [form, setForm] = useState({
    entityType: 'PURCHASE',
    name: '',
    minAmount: '0',
    maxAmount: '',
    priority: 100,
    isActive: true,
    levels: [{ levelNo: 1, approverRoleCode: 'PM', requireDistinctApprover: true }],
  });

  const loadData = () => {
    dispatch(fetchApprovalPoliciesThunk());
    dispatch(fetchRolesAndPermissionsThunk());
    insightService
      .getApprovalOverview()
      .then((res) => setPolicyGaps(Array.isArray(res?.gaps) ? res.gaps : []))
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const tabItems = useMemo(() => {
    const counts = {};
    for (const p of policies) {
      counts[p.entityType] = (counts[p.entityType] || 0) + 1;
    }
    const items = ENTITY_TYPES
      .filter((t) => (counts[t] || 0) > 0)
      .map((t) => ({
        key: t,
        label: getDocumentLabel(t),
        count: counts[t] || 0,
      }));
    return [
      { key: 'ALL', label: 'All Rules', count: policies.length },
      ...items,
    ];
  }, [policies]);

  const activeTab = tabItems.some((t) => t.key === selectedType) ? selectedType : 'ALL';

  const visiblePolicies = useMemo(() => {
    const list = activeTab === 'ALL' ? policies : policies.filter((p) => p.entityType === activeTab);
    return [...list].sort((a, b) => {
      if (a.entityType !== b.entityType) return ENTITY_TYPES.indexOf(a.entityType) - ENTITY_TYPES.indexOf(b.entityType);
      return Number(a.priority || 0) - Number(b.priority || 0);
    });
  }, [policies, activeTab]);

  const roleOptions = roles.length
    ? roles.map((r) => ({ value: r.code, label: getRoleLabel(r.code, r.name) }))
    : [
        { value: 'PM', label: 'Purchase Manager' },
        { value: 'AC', label: 'Accountant' },
        { value: 'OW', label: 'Owner / Super Admin' },
      ];

  const openModal = (policy = null) => {
    if (policy) {
      setEditing(policy);
      setForm({
        entityType: policy.entityType,
        name: policy.name,
        minAmount: String(policy.minAmount ?? '0'),
        maxAmount: policy.maxAmount !== null && policy.maxAmount !== undefined ? String(policy.maxAmount) : '',
        priority: policy.priority ?? 100,
        isActive: policy.isActive !== false,
        levels: (policy.levels || []).length
          ? policy.levels.map((l, idx) => ({
              levelNo: l.levelNo || idx + 1,
              approverRoleCode: l.approverRole?.code || l.approverRoleCode || 'OW',
              requireDistinctApprover: l.requireDistinctApprover !== false,
            }))
          : [{ levelNo: 1, approverRoleCode: 'OW', requireDistinctApprover: true }],
      });
    } else {
      setEditing(null);
      setForm({
        entityType: activeTab !== 'ALL' ? activeTab : 'PURCHASE',
        name: '',
        minAmount: '0',
        maxAmount: '',
        priority: 100,
        isActive: true,
        levels: [{ levelNo: 1, approverRoleCode: 'PM', requireDistinctApprover: true }],
      });
    }
    setModalOpen(true);
  };

  const addLevel = () => {
    setForm((prev) => ({
      ...prev,
      levels: [
        ...prev.levels,
        { levelNo: prev.levels.length + 1, approverRoleCode: 'OW', requireDistinctApprover: true },
      ],
    }));
  };

  const removeLevel = (idx) => {
    if (form.levels.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      levels: prev.levels
        .filter((_, i) => i !== idx)
        .map((l, i) => ({ ...l, levelNo: i + 1 })),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      await dispatch(
        saveApprovalPolicyThunk({
          isEdit: Boolean(editing),
          id: editing?.id,
          version: editing?.version,
          ...(editing ? {} : { entityType: form.entityType }),
          name: form.name.trim(),
          minAmount: form.minAmount || '0',
          maxAmount: form.maxAmount === '' ? null : form.maxAmount,
          priority: Number(form.priority) || 100,
          isActive: Boolean(form.isActive),
          levels: form.levels.map((l, idx) => ({
            levelNo: idx + 1,
            approverRoleCode: l.approverRoleCode,
            requireDistinctApprover: Boolean(l.requireDistinctApprover),
          })),
        })
      ).unwrap();
      setModalOpen(false);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Could not save the approval rule.' }));
    }
  };

  const handleToggleActive = async (policy) => {
    try {
      await dispatch(
        saveApprovalPolicyThunk({
          isEdit: true,
          id: policy.id,
          version: policy.version,
          isActive: !policy.isActive,
        })
      ).unwrap();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Could not update the rule status.' }));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Approval Rules"
        subtitle="Pick a document type below to see or edit who approves it for each amount range."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadData}>Refresh</Button>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>
              {activeTab !== 'ALL' ? `Add ${getDocumentLabel(activeTab)} Rule` : 'Add Approval Rule'}
            </Button>
          </div>
        }
      />

      {policyGaps.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs space-y-1">
          <p className="font-bold text-main">Heads Up — Some amounts do not have an approval rule ({policyGaps.length})</p>
          {policyGaps.slice(0, 6).map((g, idx) => (
            <p key={idx} className="text-muted">• {g.message}</p>
          ))}
        </div>
      )}

      <Tabs tabs={tabItems} activeTab={activeTab} onChange={setSelectedType} />

      <div className="space-y-2.5">
        {visiblePolicies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-12 flex flex-col items-center text-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-alt border border-border text-muted">
              <LuShieldCheck className="h-6 w-6" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm font-bold text-main">
                {activeTab !== 'ALL'
                  ? `No approval rules for ${getDocumentLabel(activeTab)}`
                  : 'No approval rules configured yet'}
              </h3>
              <p className="text-xs text-muted leading-relaxed">
                Add a rule to decide who approves each amount range — or create an auto-approve rule so entries post immediately without manual approval.
              </p>
            </div>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>
              {activeTab !== 'ALL' ? `Create First ${getDocumentLabel(activeTab)} Rule` : 'Create First Rule'}
            </Button>
          </div>
        ) : (
          visiblePolicies.map((policy) => {
            const levels = policy.levels || [];
            const isAutoApprove = Boolean(policy.autoApprove) || levels.length === 0;
            const badgeClass = DOCUMENT_TYPE_BADGE_CLASS[policy.entityType] || 'bg-surface-alt text-main border-border';

            return (
              <div
                key={policy.id}
                className="rounded-xl border border-border bg-surface p-4 shadow-xs transition-colors hover:border-accent/40 flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {activeTab === 'ALL' && (
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}>
                          {getDocumentLabel(policy.entityType)}
                        </span>
                      )}
                      <h3 className="text-sm font-bold text-main">{policy.name}</h3>
                      <Badge status={policy.isActive ? 'Active' : 'Inactive'} />
                    </div>
                    <p className="text-xs text-muted">
                      Applies when amount is{' '}
                      <strong className="text-main tabular-nums-slashed">
                        {formatAmountRange(policy.minAmount, policy.maxAmount)}
                      </strong>
                      {formatOrderNote(policy.priority) ? ` • ${formatOrderNote(policy.priority)}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="xs" variant="outline" onClick={() => handleToggleActive(policy)}>
                      {policy.isActive ? 'Turn Off' : 'Turn On'}
                    </Button>
                    <Button size="xs" variant="ghost" icon={LuPencil} onClick={() => openModal(policy)}>Edit</Button>
                    <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setDeleteTarget(policy)} aria-label="Delete rule" />
                  </div>
                </div>

                <div className="rounded-lg bg-surface-alt/60 border border-border/70 px-3 py-2.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted mr-1">
                    Flow:
                  </span>
                  {isAutoApprove ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                      <LuCheck className="h-3.5 w-3.5" />
                      Approved automatically (no manual check)
                    </span>
                  ) : (
                    levels.map((lvl, idx) => {
                      const roleCode = lvl.approverRole?.code || lvl.approverRoleCode;
                      return (
                        <div key={lvl.id || idx} className="inline-flex items-center gap-2">
                          <div
                            className="inline-flex items-center gap-2 rounded-full border border-border bg-surface pl-1.5 pr-3 py-1 text-xs"
                            title={lvl.requireDistinctApprover ? 'Cannot approve their own entry' : 'Any user with this role can approve'}
                          >
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent/15 text-[11px] font-bold text-accent">
                              {lvl.levelNo}
                            </span>
                            <span className="font-semibold text-main">
                              {getRoleLabel(roleCode, lvl.approverRole?.name)}
                            </span>
                          </div>
                          {idx < levels.length - 1 && <LuArrowRight className="h-3.5 w-3.5 text-muted shrink-0" />}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit Rule: ${editing.name}` : 'Add New Approval Rule'} size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Document Type"
              required
              disabled={Boolean(editing)}
              value={form.entityType}
              onChange={(e) => setForm({ ...form, entityType: e.target.value })}
              options={ENTITY_TYPES.map((t) => ({ value: t, label: getDocumentLabel(t) }))}
            />
            <Input
              label="Rule Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Large Purchase Bills (above ₹1,00,000)"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="From Amount (₹)"
              type="number"
              step="0.01"
              required
              value={form.minAmount}
              onChange={(e) => setForm({ ...form, minAmount: e.target.value })}
            />
            <Input
              label="Up To Amount (₹, optional)"
              type="number"
              step="0.01"
              value={form.maxAmount}
              onChange={(e) => setForm({ ...form, maxAmount: e.target.value })}
              placeholder="Leave blank for no limit"
            />
            <Input
              label="Check Order (smaller number first)"
              type="number"
              min="1"
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
            />
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3 bg-surface-alt/40">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-main">Approval Steps (in order)</p>
              <Button type="button" size="xs" variant="outline" icon={LuPlus} onClick={addLevel}>Add Step</Button>
            </div>
            {form.levels.map((lvl, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <span className="sm:col-span-2 text-xs font-bold text-accent">Step {idx + 1}</span>
                <div className="sm:col-span-5">
                  <Select
                    size="sm"
                    value={lvl.approverRoleCode}
                    options={roleOptions}
                    onChange={(e) => {
                      const next = [...form.levels];
                      next[idx] = { ...next[idx], approverRoleCode: e.target.value };
                      setForm({ ...form, levels: next });
                    }}
                  />
                </div>
                <label className="sm:col-span-4 inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(lvl.requireDistinctApprover)}
                    onChange={(e) => {
                      const next = [...form.levels];
                      next[idx] = { ...next[idx], requireDistinctApprover: e.target.checked };
                      setForm({ ...form, levels: next });
                    }}
                    className="h-4 w-4 accent-truffle"
                  />
                  <span>Must be a different person than who entered it</span>
                </label>
                <div className="sm:col-span-1 text-right">
                  {form.levels.length > 1 && (
                    <Button type="button" size="xs" variant="ghost" icon={LuTrash2} onClick={() => removeLevel(idx)} />
                  )}
                </div>
              </div>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.isActive)}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 accent-truffle"
            />
            <span>Rule is active (apply to new entries)</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Rule</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await dispatch(deleteApprovalPolicyThunk(deleteTarget.id)).unwrap();
          } catch (err) {
            dispatch(pushToast({ type: 'error', message: err?.message || 'Could not delete rule.' }));
          } finally {
            setDeleteTarget(null);
          }
        }}
        title="Delete Approval Rule"
        message={`Permanently delete "${deleteTarget?.name || ''}" from the database? If this rule was used by past approvals, turn it off instead.`}
        confirmLabel="Delete Permanently"
        confirmVariant="danger"
      />
    </div>
  );
}
