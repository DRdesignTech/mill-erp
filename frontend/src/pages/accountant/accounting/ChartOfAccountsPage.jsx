import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuLandmark, LuWallet } from 'react-icons/lu';
import { saveAccountThunk } from '@/store/slices/accountingSlice';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { formatINR, toPaise } from '@/utils/formatters';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import StatCard from '@/components/shared/StatCard';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

const GROUPS = ['Assets', 'Liabilities', 'Equity', 'Income', 'Expenses'];

export default function ChartOfAccountsPage() {
  const dispatch = useDispatch();
  const statements = useSelector(selectFinancialStatements);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '5200', name: '', group: 'Expenses', subGroup: 'Operating Expenses', normalBalance: 'Dr', openingRupees: '0' });
  const [saving, setSaving] = useState(false);

  const cashBankRows = useMemo(
    () => statements.trialRows.filter((r) => r.subGroup === 'Cash & Bank'),
    [statements.trialRows]
  );

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await dispatch(
        saveAccountThunk({
          ...form,
          openingPaise: toPaise(form.openingRupees),
        })
      ).unwrap();
      dispatch(pushToast({ type: 'success', message: `Account "${form.name}" added to Chart of Accounts.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Chart of Accounts, Cash & Bank"
        subtitle="Hierarchical account heads with live closing balances computed from all vouchers"
        actions={<Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>Add Ledger Account</Button>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        {cashBankRows.map((cb) => (
          <StatCard
            key={cb.id}
            label={`${cb.code} • ${cb.name}`}
            value={formatINR(cb.closingDebitPaise - cb.closingCreditPaise)}
            subtext={cb.id === 'acc-cash' ? 'Cash Counter' : 'Bank Account'}
            icon={cb.id === 'acc-cash' ? LuWallet : LuLandmark}
            tone="info"
          />
        ))}
      </div>

      <div className="space-y-4">
        {GROUPS.map((grp) => {
          const rows = statements.trialRows.filter((r) => r.group === grp);
          return (
            <Card key={grp} title={`${grp} (${rows.length})`}>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border text-muted">
                      <th className="py-1.5 text-left w-24">Code</th>
                      <th className="py-1.5 text-left">Account Name</th>
                      <th className="py-1.5 text-left">Sub-Group</th>
                      <th className="py-1.5 text-right">Closing Dr</th>
                      <th className="py-1.5 text-right">Closing Cr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2 tabular-nums-slashed font-medium text-muted">{r.code}</td>
                        <td className="py-2 font-medium text-main">{r.name}</td>
                        <td className="py-2 text-muted">{r.subGroup}</td>
                        <td className="py-2 text-right tabular-nums-slashed">{r.closingDebitPaise ? formatINR(r.closingDebitPaise) : '—'}</td>
                        <td className="py-2 text-right tabular-nums-slashed">{r.closingCreditPaise ? formatINR(r.closingCreditPaise) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add Account Head" size="sm">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <Select
              label="Group"
              options={GROUPS}
              value={form.group}
              onChange={(e) =>
                setForm({
                  ...form,
                  group: e.target.value,
                  normalBalance: e.target.value === 'Assets' || e.target.value === 'Expenses' ? 'Dr' : 'Cr',
                })
              }
            />
          </div>
          <Input label="Account Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Sub-Group" value={form.subGroup} onChange={(e) => setForm({ ...form, subGroup: e.target.value })} />
          <Input label="Opening Balance (₹)" type="number" step="0.01" value={form.openingRupees} onChange={(e) => setForm({ ...form, openingRupees: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Create Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
