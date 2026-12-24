import { useState, useEffect, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuStar, LuPower, LuPowerOff, LuTrash2 } from 'react-icons/lu';
import { masterService } from '@/services/masterService';
import { pushToast } from '@/store/actions';
import { isValidIFSC } from '@/utils/validators';
import { formatINR } from '@/utils/formatters';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const EMPTY_FORM = {
  label: '',
  bankName: '',
  branch: '',
  accountNumber: '',
  ifsc: '',
  upiId: '',
  accountType: 'CURRENT',
  openingBalance: '0',
  openingBalanceSide: 'DR',
  isDefault: false,
};

export default function CompanyBankAccountsCard({ canEdit = false }) {
  const dispatch = useDispatch();
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await masterService.listCompanyBankAccounts();
      setAccounts(Array.isArray(list) ? list : []);
    } catch {
      // Non-blocking if bank.view permission is absent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    masterService.listCompanyBankAccounts()
      .then((list) => {
        if (active) setAccounts(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const openModal = (acc = null) => {
    setError('');
    if (acc) {
      setEditing(acc);
      setForm({
        label: acc.label || '',
        bankName: acc.bankName || '',
        branch: acc.branch || '',
        accountNumber: '',
        ifsc: acc.ifsc || '',
        upiId: acc.upiId || '',
        accountType: acc.accountType || 'CURRENT',
        openingBalance: String(acc.openingBalance ?? 0),
        openingBalanceSide: acc.openingBalanceSide || 'DR',
        isDefault: Boolean(acc.isDefault),
      });
    } else {
      setEditing(null);
      setForm({ ...EMPTY_FORM, isDefault: accounts.length === 0 });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.label.trim() || !form.bankName.trim()) {
      return setError('Label and bank name are required.');
    }
    if (!editing && !form.accountNumber.trim()) {
      return setError('Account number is required.');
    }
    if (!isValidIFSC(form.ifsc)) {
      return setError('Invalid 11-character IFSC code.');
    }

    setSaving(true);
    try {
      const openingNum = Number(form.openingBalance) || 0;
      const payload = {
        label: form.label.trim(),
        bankName: form.bankName.trim(),
        branch: form.branch.trim() || undefined,
        ifsc: form.ifsc.trim().toUpperCase(),
        upiId: form.upiId.trim() || undefined,
        accountType: form.accountType,
        openingBalance: openingNum,
        ...(openingNum > 0 ? { openingBalanceSide: form.openingBalanceSide } : {}),
        isDefault: form.isDefault,
      };
      if (form.accountNumber.trim()) {
        payload.accountNumber = form.accountNumber.trim();
      }
      if (editing) {
        if (editing.version !== undefined) payload.version = editing.version;
        await masterService.updateCompanyBankAccount(editing.id, payload);
        dispatch(pushToast({ type: 'success', message: 'Company bank account updated.' }));
      } else {
        await masterService.createCompanyBankAccount(payload);
        dispatch(pushToast({ type: 'success', message: 'Company bank account created.' }));
      }
      setModalOpen(false);
      await loadAccounts();
    } catch (err) {
      setError(err?.message || 'Failed to save company bank account.');
    } finally {
      setSaving(false);
    }
  };

  const handleMakeDefault = async (id) => {
    try {
      await masterService.makeCompanyBankDefault(id);
      dispatch(pushToast({ type: 'success', message: 'Default company bank updated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update default bank.' }));
    }
  };

  const handleDeactivate = async (id) => {
    try {
      await masterService.deactivateCompanyBankAccount(id);
      dispatch(pushToast({ type: 'success', message: 'Company bank account deactivated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to deactivate bank.' }));
    }
  };

  const handleActivate = async (id) => {
    try {
      await masterService.activateCompanyBankAccount(id);
      dispatch(pushToast({ type: 'success', message: 'Company bank account activated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to activate bank.' }));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await masterService.deleteCompanyBankAccount(deleteTarget.id);
      dispatch(pushToast({ type: 'success', message: `"${deleteTarget.label}" deleted permanently.` }));
      setDeleteTarget(null);
      await loadAccounts();
    } catch (err) {
      dispatch(
        pushToast({
          type: 'error',
          message: err?.message || 'Cannot delete bank account with existing amount or transactions.',
        })
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mt-4">
      <Card
        title="Company Bank Accounts"
        subtitle="Manage mill current, savings, and cash-credit accounts for receipts, payments, and reconciliation"
        action={
          canEdit ? (
            <Button type="button" size="xs" variant="outline" icon={LuPlus} onClick={() => openModal(null)}>
              Add Bank Account
            </Button>
          ) : null
        }
      >
        {loading && !accounts.length ? (
          <p className="text-xs text-muted">Loading company bank accounts...</p>
        ) : !accounts.length ? (
          <p className="text-xs text-muted">No company bank accounts configured yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-xl border border-border bg-surface-alt/40 p-3 text-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-main">{acc.label}</p>
                    <p className="text-[11px] text-muted">
                      {acc.bankName} {acc.branch ? `• ${acc.branch}` : ''} ({acc.accountType})
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {acc.isDefault && <Badge status="Approved" label="Default" />}
                    <Badge status={acc.isActive === false ? 'Inactive' : 'Active'} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  <span className="text-muted tabular-nums-slashed">
                    A/C: <strong className="text-main">{acc.maskedAccountNumber || `XXXXXX${acc.accountLast4 || '0000'}`}</strong>
                  </span>
                  <span className="text-muted tabular-nums-slashed">IFSC: <strong className="text-main">{acc.ifsc}</strong></span>
                  <span className="text-muted tabular-nums-slashed">
                    Opening: <strong className="text-main">{formatINR(Math.round(Number(acc.openingBalance || 0) * 100))}</strong>
                  </span>
                  {acc.upiId && <span className="text-muted truncate">UPI: <strong className="text-main">{acc.upiId}</strong></span>}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {acc.isActive !== false ? (
                      <>
                        <Button type="button" size="xs" variant="ghost" icon={LuPencil} onClick={() => openModal(acc)}>
                          Edit
                        </Button>
                        {!acc.isDefault && (
                          <Button type="button" size="xs" variant="outline" icon={LuStar} onClick={() => handleMakeDefault(acc.id)}>
                            Make Default
                          </Button>
                        )}
                        <Button type="button" size="xs" variant="ghost" icon={LuPowerOff} onClick={() => handleDeactivate(acc.id)}>
                          Deactivate
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button type="button" size="xs" variant="outline" icon={LuPower} onClick={() => handleActivate(acc.id)}>
                          Activate
                        </Button>
                        {!acc.isDefault && Number(acc.openingBalance || 0) === 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            className="text-danger hover:bg-danger/10"
                            icon={LuTrash2}
                            title="Delete unused inactive bank account"
                            onClick={() => setDeleteTarget(acc)}
                          >
                            Delete
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Company Bank Account' : 'Add Company Bank Account'} size="md">
        <form onSubmit={handleSave} className="space-y-3">
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Account Label" required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="HDFC Main Current" />
            <Select
              label="Account Type"
              options={[
                { value: 'CURRENT', label: 'Current Account' },
                { value: 'SAVINGS', label: 'Savings Account' },
                { value: 'CASH_CREDIT', label: 'Cash Credit (CC)' },
              ]}
              value={form.accountType}
              onChange={(e) => setForm({ ...form, accountType: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Bank Name" required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            <Input label="Branch" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Account Number"
              required={!editing}
              placeholder={editing ? 'Leave blank to keep existing' : ''}
              value={form.accountNumber}
              onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
              className="tabular-nums-slashed"
            />
            <Input
              label="IFSC Code"
              required
              value={form.ifsc}
              onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })}
              className="tabular-nums-slashed"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="UPI ID" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} />
            <Input label="Opening Balance (₹)" type="number" step="0.01" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
            <Select
              label="Side"
              options={[
                { value: 'DR', label: 'DR' },
                { value: 'CR', label: 'CR' },
              ]}
              value={form.openingBalanceSide}
              onChange={(e) => setForm({ ...form, openingBalanceSide: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-main cursor-pointer">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="h-4 w-4 accent-truffle"
            />
            Set as default company bank account
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Bank Account</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title="Delete Inactive Bank Account?"
        message={`Permanently delete "${deleteTarget?.label || 'this bank account'}" (${deleteTarget?.bankName || ''} • ${deleteTarget?.ifsc || ''})? Deletion is only allowed if it has zero opening balance and no linked receipts, payments, expenses, statements, or journal entries.`}
        confirmLabel="Delete Bank"
        confirmVariant="danger"
      />
    </div>
  );
}
