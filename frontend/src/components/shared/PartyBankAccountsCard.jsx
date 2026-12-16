import { useState, useEffect, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuStar, LuPower, LuPowerOff } from 'react-icons/lu';
import { masterService } from '@/services/masterService';
import { pushToast } from '@/store/actions';
import { isValidIFSC } from '@/utils/validators';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const EMPTY_BANK = {
  accountHolder: '',
  bankName: '',
  branch: '',
  accountNumber: '',
  ifsc: '',
  upiId: '',
  isPrimary: true,
};

export default function PartyBankAccountsCard({
  partyId,
  partyName = '',
  canEdit = false,
  canViewSensitive = false,
  initialAccounts = [],
}) {
  const dispatch = useDispatch();
  const [accounts, setAccounts] = useState(initialAccounts);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_BANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadAccounts = useCallback(async () => {
    if (!partyId || !/^[0-9a-f-]{36}$/i.test(partyId)) return;
    setLoading(true);
    try {
      const list = await masterService.listPartyBankAccounts(partyId);
      setAccounts(Array.isArray(list) ? list : []);
    } catch {
      // Keep fallback accounts if unavailable
    } finally {
      setLoading(false);
    }
  }, [partyId]);

  useEffect(() => {
    if (!partyId || !/^[0-9a-f-]{36}$/i.test(partyId)) return undefined;
    let active = true;
    masterService.listPartyBankAccounts(partyId)
      .then((list) => {
        if (active) setAccounts(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [partyId]);

  const openModal = (acc = null) => {
    setError('');
    if (acc) {
      setEditing(acc);
      setForm({
        accountHolder: acc.accountHolder || partyName || '',
        bankName: acc.bankName || '',
        branch: acc.branch || '',
        accountNumber: acc.accountNumber || '',
        ifsc: acc.ifsc || '',
        upiId: acc.upiId || '',
        isPrimary: Boolean(acc.isPrimary),
      });
    } else {
      setEditing(null);
      setForm({ ...EMPTY_BANK, accountHolder: partyName || '', isPrimary: accounts.length === 0 });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.accountHolder.trim() || !form.bankName.trim()) {
      return setError('Account holder and bank name are required.');
    }
    if (!editing && !form.accountNumber.trim()) {
      return setError('Account number is required.');
    }
    if (!isValidIFSC(form.ifsc)) {
      return setError('Invalid 11-character IFSC code.');
    }

    setSaving(true);
    try {
      const payload = {
        accountHolder: form.accountHolder.trim(),
        bankName: form.bankName.trim(),
        branch: form.branch.trim() || undefined,
        ifsc: form.ifsc.trim().toUpperCase(),
        upiId: form.upiId.trim() || undefined,
        isPrimary: form.isPrimary,
      };
      if (form.accountNumber.trim()) {
        payload.accountNumber = form.accountNumber.trim();
      }
      if (editing) {
        await masterService.updatePartyBankAccount(partyId, editing.id, payload);
        dispatch(pushToast({ type: 'success', message: 'Bank account updated.' }));
      } else {
        await masterService.createPartyBankAccount(partyId, payload);
        dispatch(pushToast({ type: 'success', message: 'Bank account added.' }));
      }
      setModalOpen(false);
      await loadAccounts();
    } catch (err) {
      setError(err?.message || 'Failed to save bank account.');
    } finally {
      setSaving(false);
    }
  };

  const handleMakePrimary = async (bankId) => {
    try {
      await masterService.makePartyBankPrimary(partyId, bankId);
      dispatch(pushToast({ type: 'success', message: 'Primary bank account updated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to set primary account.' }));
    }
  };

  const handleDeactivate = async (bankId) => {
    try {
      await masterService.deactivatePartyBankAccount(partyId, bankId);
      dispatch(pushToast({ type: 'success', message: 'Bank account deactivated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to deactivate account.' }));
    }
  };

  const handleActivate = async (bankId) => {
    try {
      await masterService.activatePartyBankAccount(partyId, bankId);
      dispatch(pushToast({ type: 'success', message: 'Bank account activated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to activate account.' }));
    }
  };

  return (
    <>
      <Card
        title="Bank Settlement Details"
        subtitle={!canViewSensitive ? 'Masked for your role' : undefined}
        action={
          canEdit && /^[0-9a-f-]{36}$/i.test(partyId) ? (
            <Button size="xs" variant="outline" icon={LuPlus} onClick={() => openModal(null)}>
              Add Bank
            </Button>
          ) : null
        }
      >
        {loading && !accounts.length ? (
          <p className="text-xs text-muted">Loading bank accounts...</p>
        ) : !accounts.length ? (
          <p className="text-xs text-muted">No bank accounts added yet.</p>
        ) : (
          <div className="space-y-2.5">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-lg border border-border bg-surface-alt/40 p-2.5 text-xs flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-main truncate">
                    {acc.bankName} {acc.branch ? `(${acc.branch})` : ''}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {acc.isPrimary && <Badge status="Approved" label="Primary" />}
                    <Badge status={acc.isActive === false ? 'Inactive' : 'Active'} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  <span className="text-muted">Holder: <strong className="text-main">{acc.accountHolder}</strong></span>
                  <span className="text-muted tabular-nums-slashed">
                    A/C: <strong className="text-main">{acc.accountNumber || acc.maskedAccountNumber || `XXXXXX${acc.accountLast4 || '0000'}`}</strong>
                  </span>
                  <span className="text-muted tabular-nums-slashed">IFSC: <strong className="text-main">{acc.ifsc}</strong></span>
                  {canViewSensitive && acc.upiId && (
                    <span className="text-muted truncate">UPI: <strong className="text-main">{acc.upiId}</strong></span>
                  )}
                </div>
                {canEdit && /^[0-9a-f-]{36}$/i.test(partyId) && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {acc.isActive !== false ? (
                      <>
                        <Button size="xs" variant="ghost" icon={LuPencil} onClick={() => openModal(acc)}>
                          Edit
                        </Button>
                        {!acc.isPrimary && (
                          <Button size="xs" variant="outline" icon={LuStar} onClick={() => handleMakePrimary(acc.id)}>
                            Make Primary
                          </Button>
                        )}
                        <Button size="xs" variant="ghost" icon={LuPowerOff} onClick={() => handleDeactivate(acc.id)}>
                          Deactivate
                        </Button>
                      </>
                    ) : (
                      <Button size="xs" variant="outline" icon={LuPower} onClick={() => handleActivate(acc.id)}>
                        Activate
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Bank Account' : 'Add Bank Account'} size="sm">
        <form onSubmit={handleSave} className="space-y-3">
          {error && <p className="text-xs text-danger">{error}</p>}
          <Input label="Account Holder Name" required value={form.accountHolder} onChange={(e) => setForm({ ...form, accountHolder: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Bank Name" required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            <Input label="Branch" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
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
          <Input label="UPI ID (optional)" value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} />
          <label className="flex items-center gap-2 text-xs text-main cursor-pointer">
            <input
              type="checkbox"
              checked={form.isPrimary}
              onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })}
              className="h-4 w-4 accent-truffle"
            />
            Set as primary settlement account
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Bank Account</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
