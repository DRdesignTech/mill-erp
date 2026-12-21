import { useState, useEffect, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuStar, LuPower, LuPowerOff } from 'react-icons/lu';
import { MdStarRate } from 'react-icons/md';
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
  isPartyInactive = false,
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
  const [confirmAction, setConfirmAction] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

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
    loadAccounts();
  }, [loadAccounts]);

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

  const handleActivate = async (bankId) => {
    try {
      await masterService.activatePartyBankAccount(partyId, bankId);
      dispatch(pushToast({ type: 'success', message: 'Bank account activated.' }));
      await loadAccounts();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to activate account.' }));
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    try {
      if (confirmAction.type === 'primary') {
        await masterService.makePartyBankPrimary(partyId, confirmAction.account.id);
        dispatch(pushToast({ type: 'success', message: 'Primary bank account updated.' }));
      } else {
        await masterService.deactivatePartyBankAccount(partyId, confirmAction.account.id);
        dispatch(pushToast({ type: 'success', message: 'Bank account deactivated.' }));
      }
      setConfirmAction(null);
      await loadAccounts();
    } catch (err) {
      dispatch(
        pushToast({
          type: 'error',
          message:
            err?.message ||
            (confirmAction.type === 'primary'
              ? 'Failed to set primary account.'
              : 'Failed to deactivate account.'),
        })
      );
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <>
      <Card
        title="Bank Settlement Details"
        subtitle={!canViewSensitive ? 'Masked for your role' : undefined}
        action={
          canEdit && /^[0-9a-f-]{36}$/i.test(partyId) ? (
            <Button
              size="xs"
              variant="outline"
              icon={LuPlus}
              className={isPartyInactive ? '!cursor-not-allowed opacity-60' : ''}
              title={isPartyInactive ? 'Activate vendor to add bank account' : undefined}
              onClick={() => {
                if (isPartyInactive) return;
                openModal(null);
              }}
            >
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
                className={`rounded-lg border p-2.5 text-xs flex flex-col gap-1.5 transition-colors ${
                  acc.isActive === false
                    ? 'border-[#B71C1C] bg-[#B71C1C]/10'
                    : 'border-[#388E3C] bg-[#388E3C]/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-main truncate flex items-center gap-1.5">
                    {acc.isPrimary && (
                      <MdStarRate className="w-4 h-4 shrink-0 text-amber-500" title="Primary Account" />
                    )}
                    <span className="truncate">{acc.bankName} {acc.branch ? `(${acc.branch})` : ''}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {acc.isPrimary && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        <MdStarRate className="w-3 h-3 text-amber-500" />
                        Primary
                      </span>
                    )}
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
                {acc.isActive === false && !canEdit && (
                  <p className="text-[11px] font-medium text-red-700 pt-0.5">
                    Deactivated by Admin/Owner — not available for settlements.
                  </p>
                )}
                {canEdit && /^[0-9a-f-]{36}$/i.test(partyId) && (
                  <div className="flex items-center gap-1.5 pt-1">
                    {acc.isActive !== false ? (
                      <>
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuPencil}
                          className={isPartyInactive ? '!cursor-not-allowed opacity-60' : ''}
                          title={isPartyInactive ? 'Activate vendor to edit' : undefined}
                          onClick={() => {
                            if (isPartyInactive) return;
                            openModal(acc);
                          }}
                        >
                          Edit
                        </Button>
                        {!acc.isPrimary && (
                          <Button
                            size="xs"
                            variant="outline"
                            icon={LuStar}
                            className={isPartyInactive ? '!cursor-not-allowed opacity-60' : ''}
                            title={isPartyInactive ? 'Activate vendor to make primary' : undefined}
                            onClick={() => {
                              if (isPartyInactive) return;
                              setConfirmAction({ type: 'primary', account: acc });
                            }}
                          >
                            Make Primary
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="ghost"
                          icon={LuPowerOff}
                          className={isPartyInactive ? '!cursor-not-allowed opacity-60' : ''}
                          title={isPartyInactive ? 'Activate vendor to deactivate' : undefined}
                          onClick={() => {
                            if (isPartyInactive) return;
                            setConfirmAction({ type: 'deactivate', account: acc });
                          }}
                        >
                          Deactivate
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        icon={LuPower}
                        className={isPartyInactive ? '!cursor-not-allowed opacity-60' : ''}
                        title={isPartyInactive ? 'Activate vendor to activate' : undefined}
                        onClick={() => {
                          if (isPartyInactive) return;
                          handleActivate(acc.id);
                        }}
                      >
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

      <Modal
        open={!!confirmAction}
        onClose={() => !actionLoading && setConfirmAction(null)}
        title={confirmAction?.type === 'primary' ? 'Set Primary Bank Account' : 'Deactivate Bank Account'}
        size="sm"
      >
        {confirmAction && (
          <div className="space-y-3 text-xs">
            <p className="text-main">
              {confirmAction.type === 'primary'
                ? 'Are you sure you want to set this bank account as the primary settlement account?'
                : 'Are you sure you want to deactivate this bank account?'}
            </p>
            <div className="rounded-lg border border-border bg-surface-alt/50 p-2.5 space-y-1">
              <div className="font-semibold text-main">
                {confirmAction.account.bankName}
                {confirmAction.account.branch ? ` (${confirmAction.account.branch})` : ''}
              </div>
              <div className="text-muted">Holder: <strong className="text-main">{confirmAction.account.accountHolder}</strong></div>
              <div className="text-muted tabular-nums-slashed">
                A/C: <strong className="text-main">{confirmAction.account.accountNumber || confirmAction.account.maskedAccountNumber || `XXXXXX${confirmAction.account.accountLast4 || '0000'}`}</strong>
                {' · '}
                IFSC: <strong className="text-main">{confirmAction.account.ifsc}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setConfirmAction(null)} disabled={actionLoading}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={confirmAction.type === 'deactivate' ? 'danger' : 'primary'}
                onClick={handleConfirmAction}
                loading={actionLoading}
              >
                {confirmAction.type === 'primary' ? 'Confirm Make Primary' : 'Confirm Deactivate'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
