import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuTrash2, LuArrowRight, LuRefreshCw } from 'react-icons/lu';
import { fetchRolesAndPermissionsThunk } from '@/store/slices/adminSlice';
import {
  fetchApprovalPoliciesThunk,
  saveApprovalPolicyThunk,
  deleteApprovalPolicyThunk,
} from '@/store/thunks/approvalThunks';
import { insightService } from '@/services/insightService';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/Modal';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

const ENTITY_TYPES = ['PURCHASE', 'PURCHASE_RETURN', 'STOCK_ADJUSTMENT', 'RECEIPT', 'PAYMENT', 'SALES_INVOICE', 'EXPENSE'];

export default function ApprovalSettingsPage() {
  const dispatch = useDispatch();
  const policies = useSelector((state) => state.approvals.policies);
  const loading = useSelector((state) => state.approvals.policiesLoading);
  const saving = useSelector((state) => state.approvals.saving);
  const roles = useSelector((state) => state.admin.roles);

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

  const roleOptions = roles.length
    ? roles.map((r) => ({ value: r.code, label: `${r.code} — ${r.name}` }))
    : [
        { value: 'PM', label: 'PM — Purchase Manager' },
        { value: 'OW', label: 'OW — Owner' },
        { value: 'AC', label: 'AC — Accountant' },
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
        levels: (policy.levels || []).map((l, idx) => ({
          levelNo: l.levelNo || idx + 1,
          approverRoleCode: l.approverRole?.code || l.approverRoleCode || 'OW',
          requireDistinctApprover: l.requireDistinctApprover !== false,
        })),
      });
    } else {
      setEditing(null);
      setForm({
        entityType: 'PURCHASE',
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
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save approval policy.' }));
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
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update status.' }));
    }
  };

  return (
    <div>
      <PageHeader
        title="Approval Workflow Policies"
        subtitle="Configure multi-level approval chains and amount slabs per voucher type"
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadData}>Refresh</Button>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>New Policy</Button>
          </div>
        }
      />

      {policyGaps.length > 0 && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs space-y-1">
          <p className="font-bold text-main">Policy Coverage Warnings ({policyGaps.length})</p>
          {policyGaps.slice(0, 6).map((g, idx) => (
            <p key={idx} className="text-muted">• {g.message}</p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {policies.map((policy) => (
          <Card
            key={policy.id}
            title={policy.name}
            subtitle={`${policy.entityType} • Slab: ₹${policy.minAmount} – ${policy.maxAmount ? `₹${policy.maxAmount}` : 'Unlimited'} • Priority ${policy.priority}`}
            action={
              <div className="flex items-center gap-1.5">
                <Badge status={policy.isActive ? 'Active' : 'Inactive'} />
                <Button size="xs" variant="ghost" icon={LuPencil} onClick={() => openModal(policy)}>Edit</Button>
                <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => setDeleteTarget(policy)} aria-label="Delete policy" />
              </div>
            }
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {(policy.levels || []).map((lvl, idx) => (
                  <div key={lvl.id || idx} className="flex items-center gap-1.5">
                    <div className="rounded-lg border border-border bg-surface-alt px-2.5 py-1.5 text-xs">
                      <span className="font-bold text-accent">
                        L{lvl.levelNo}: {lvl.approverRole?.code || lvl.approverRoleCode}
                      </span>
                      <span className="text-muted block text-[11px]">
                        {lvl.approverRole?.name || ''}
                        {lvl.requireDistinctApprover ? ' (Distinct)' : ''}
                      </span>
                    </div>
                    {idx < (policy.levels || []).length - 1 && <LuArrowRight className="h-3.5 w-3.5 text-muted" />}
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <Button size="xs" variant="outline" onClick={() => handleToggleActive(policy)}>
                  {policy.isActive ? 'Disable Policy' : 'Enable Policy'}
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${editing.name}` : 'New Approval Policy'} size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Voucher / Entity Type"
              required
              disabled={Boolean(editing)}
              value={form.entityType}
              onChange={(e) => setForm({ ...form, entityType: e.target.value })}
              options={ENTITY_TYPES.map((t) => ({ value: t, label: t }))}
            />
            <Input
              label="Policy Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. High-Value Mandi Purchases (> ₹1L)"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="Min Amount (₹)" type="number" step="0.01" required value={form.minAmount} onChange={(e) => setForm({ ...form, minAmount: e.target.value })} />
            <Input label="Max Amount (₹, optional)" type="number" step="0.01" value={form.maxAmount} onChange={(e) => setForm({ ...form, maxAmount: e.target.value })} />
            <Input label="Priority (lower wins)" type="number" min="1" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} />
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3 bg-surface-alt/40">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-main">Approval Levels</p>
              <Button type="button" size="xs" variant="outline" icon={LuPlus} onClick={addLevel}>Add Level</Button>
            </div>
            {form.levels.map((lvl, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <span className="sm:col-span-2 text-xs font-bold text-accent">Level {idx + 1}</span>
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
                  <span>Must differ from creator</span>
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
            <span>Policy Active</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Policy</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await dispatch(deleteApprovalPolicyThunk(deleteTarget.id)).unwrap();
          setDeleteTarget(null);
        }}
        title="Delete Approval Policy"
        message={`Delete "${deleteTarget?.name || ''}"? Existing in-flight approvals will continue, while future submissions will use remaining policies.`}
        confirmLabel="Delete"
        confirmVariant="danger"
      />
    </div>
  );
}
