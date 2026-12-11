import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuArrowRight } from 'react-icons/lu';
import { saveApprovalRulesThunk } from '@/store/slices/adminSlice';
import { addActivityLog, pushToast } from '@/store/actions';
import { formatINR, toPaise } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';

export default function ApprovalSettingsPage() {
  const dispatch = useDispatch();
  const rules = useSelector((state) => state.admin.approvalRules);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(rules)));
  const [saving, setSaving] = useState(false);

  const updateRule = (id, patch) => {
    setDraft((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await dispatch(saveApprovalRulesThunk(draft)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Approval Settings',
          action: 'Updated',
          details: 'Updated configurable approval workflow rules & amount thresholds',
        })
      );
      dispatch(pushToast({ type: 'success', message: 'Approval workflow settings saved.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Approval Workflow Settings"
        subtitle="Define multi-level approval chains and Owner escalation thresholds"
        actions={
          <Button icon={LuSave} loading={saving} onClick={handleSave}>
            Save Workflow Rules
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {draft.map((rule) => (
          <Card
            key={rule.id}
            title={rule.label}
            subtitle={`Module: ${rule.module}`}
            action={
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                  className="h-4 w-4 accent-truffle"
                />
                <span>Enabled</span>
              </label>
            }
          >
            <div className="space-y-3">
              <Input
                label="Owner Escalation Threshold (₹)"
                type="number"
                value={Math.round(rule.thresholdPaise / 100)}
                onChange={(e) => updateRule(rule.id, { thresholdPaise: toPaise(e.target.value) })}
                helperText={`Above ${formatINR(rule.thresholdPaise)} requires Owner sign-off`}
              />
              <div>
                <p className="text-xs font-medium text-main mb-2">Approval Chain</p>
                <div className="flex flex-wrap items-center gap-2">
                  {rule.steps.map((s, idx) => (
                    <div key={s.order} className="flex items-center gap-1.5">
                      <div className="rounded-lg border border-border bg-surface-alt px-2.5 py-1.5 text-xs">
                        <span className="font-bold text-accent">{s.roleCode}</span>
                        <span className="text-muted block text-[11px]">{s.action}</span>
                      </div>
                      {idx < rule.steps.length - 1 && <LuArrowRight className="h-3.5 w-3.5 text-muted" />}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
