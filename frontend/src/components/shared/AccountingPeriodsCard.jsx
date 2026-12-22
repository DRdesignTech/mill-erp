import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuCalendar, /* LuLock, LuLockOpen, */ LuPlus, LuRefreshCw /* , LuCheck */ } from 'react-icons/lu';
import {
  fetchFinancialYearsThunk,
  createFinancialYearThunk,
  closeFinancialYearThunk,
  reopenFinancialYearThunk,
  fetchAccountingSettingsThunk,
  // updateLockDateThunk,
} from '@/store/slices/accountingSlice';
// import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import { formatDate } from '@/utils/formatters';
import Card from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function AccountingPeriodsCard({ canManage = false }) {
  const dispatch = useDispatch();
  // const { can } = usePermission();
  const financialYears = useSelector((state) => state.accounting.financialYears) || [];
  // const accountingSettings = useSelector((state) => state.accounting.accountingSettings);

  const [loading, setLoading] = useState(false);
  // const [lockDraft, setLockDraft] = useState(null);
  // const [savingLock, setSavingLock] = useState(false);

  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [fyForm, setFyForm] = useState({ label: '', startDate: '', endDate: '' });
  const [savingFy, setSavingFy] = useState(false);
  const [fyError, setFyError] = useState('');
  const [fyActionDialog, setFyActionDialog] = useState(null); // { mode: 'close' | 'reopen', fy }

  const loadData = async () => {
    setLoading(true);
    try {
      await Promise.all([
        dispatch(fetchFinancialYearsThunk()).unwrap(),
        dispatch(fetchAccountingSettingsThunk()).unwrap(),
      ]);
    } catch {
      // Handled gracefully if user lacks permission
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    dispatch(fetchFinancialYearsThunk());
    dispatch(fetchAccountingSettingsThunk());
  }, [dispatch]);

  /* Books Lock Date handler hidden from UI (backend kept intact)
  const currentLockDate = accountingSettings?.lockDate
    ? String(accountingSettings.lockDate).slice(0, 10)
    : '';
  const lockValue = lockDraft !== null ? lockDraft : currentLockDate;

  const handleSaveLockDate = async (nextDate) => {
    setSavingLock(true);
    try {
      await dispatch(updateLockDateThunk(nextDate || null)).unwrap();
      setLockDraft(null);
      dispatch(
        pushToast({
          type: 'success',
          title: nextDate ? 'Period lock date updated' : 'Period lock cleared',
          message: nextDate
            ? `No entries allowed on or before ${formatDate(nextDate)}`
            : 'All open financial years allow posting.',
        })
      );
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Lock update failed', message: err.message }));
    } finally {
      setSavingLock(false);
    }
  };
  */

  const handleAutoCreateNextFy = async () => {
    setSavingFy(true);
    try {
      const created = await dispatch(createFinancialYearThunk({})).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          title: 'Financial Year created',
          message: `FY ${created?.label || ''} added.`,
        })
      );
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Failed to create FY', message: err.message }));
    } finally {
      setSavingFy(false);
    }
  };

  const handleCustomCreateFy = async (e) => {
    e.preventDefault();
    setFyError('');
    if (fyForm.label && !/^\d{4}-\d{2}$/.test(fyForm.label.trim())) {
      setFyError('Label must be in YYYY-YY format (e.g. 2027-28).');
      return;
    }
    if ((fyForm.startDate && !fyForm.endDate) || (!fyForm.startDate && fyForm.endDate)) {
      setFyError('Provide both Start Date and End Date, or leave all blank to auto-detect next FY.');
      return;
    }
    setSavingFy(true);
    try {
      const payload = {};
      if (fyForm.label.trim()) payload.label = fyForm.label.trim();
      if (fyForm.startDate) payload.startDate = fyForm.startDate;
      if (fyForm.endDate) payload.endDate = fyForm.endDate;
      const created = await dispatch(createFinancialYearThunk(payload)).unwrap();
      setFyModalOpen(false);
      setFyForm({ label: '', startDate: '', endDate: '' });
      dispatch(
        pushToast({
          type: 'success',
          title: 'Financial Year created',
          message: `FY ${created?.label || ''} is ready.`,
        })
      );
    } catch (err) {
      setFyError(err.message || 'Unable to create financial year.');
    } finally {
      setSavingFy(false);
    }
  };

  return (
    <Card
      title="Accounting Periods & Period Lock"
      subtitle="Manage Indian Financial Years (Apr–Mar) and restrict backdated voucher posting"
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={LuRefreshCw}
            onClick={loadData}
            disabled={loading}
          >
            Refresh
          </Button>
          {canManage && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={LuCalendar}
                onClick={() => {
                  setFyError('');
                  setFyForm({ label: '', startDate: '', endDate: '' });
                  setFyModalOpen(true);
                }}
              >
                Custom FY
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={LuPlus}
                onClick={handleAutoCreateNextFy}
                disabled={savingFy}
              >
                {savingFy ? 'Adding...' : 'Create Next FY'}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-1">
        {/* Books Lock Date control hidden from UI (backend kept intact)
        <div className="rounded-xl border border-border bg-surface-alt/40 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {currentLockDate ? (
                <LuLock className="h-4 w-4 text-warning" />
              ) : (
                <LuLockOpen className="h-4 w-4 text-success" />
              )}
              <span className="text-sm font-semibold text-main">Books Lock Date</span>
            </div>
            {currentLockDate ? (
              <Badge tone="warning">Locked ≤ {formatDate(currentLockDate)}</Badge>
            ) : (
              <Badge tone="success">Unlocked</Badge>
            )}
          </div>
          <p className="text-xs text-muted">
            No manual journals, contra vouchers, or reversals can be posted on or before the lock date.
          </p>

          {canManage && (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <div className="min-w-[180px] flex-1">
                <Input
                  label="Lock entries on or before"
                  type="date"
                  value={lockValue}
                  onChange={(e) => setLockDraft(e.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={LuCheck}
                disabled={savingLock || !lockValue}
                onClick={() => handleSaveLockDate(lockValue)}
              >
                {savingLock ? 'Saving...' : 'Set Lock Date'}
              </Button>
              {currentLockDate && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={savingLock}
                  onClick={() => handleSaveLockDate(null)}
                >
                  Clear Lock
                </Button>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs">
            <span className="text-muted">Opening Balances Status</span>
            {accountingSettings?.openingBalancesPostedAt ? (
              <Badge tone="success">
                Posted on {formatDate(accountingSettings.openingBalancesPostedAt)}
              </Badge>
            ) : (
              <Badge tone="neutral">Not Posted Yet</Badge>
            )}
          </div>
        </div>
        */}

        {/* Financial Years Table */}
        <div className="rounded-xl border border-border overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-surface-alt/70 border-b border-border text-muted uppercase tracking-wider">
              <tr>
                <th className="px-3 py-2 text-left font-medium">FY Label</th>
                <th className="px-3 py-2 text-left font-medium">Start Date</th>
                <th className="px-3 py-2 text-left font-medium">End Date</th>
                <th className="px-3 py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {financialYears.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-center text-muted">
                    {loading ? 'Loading financial years...' : 'No financial years configured.'}
                  </td>
                </tr>
              ) : (
                financialYears.map((fy) => (
                  <tr key={fy.id || fy.label} className="hover:bg-surface-alt/30">
                    <td className="px-3 py-2 font-semibold text-main num">{fy.label}</td>
                    <td className="px-3 py-2 text-muted">{formatDate(fy.startDate)}</td>
                    <td className="px-3 py-2 text-muted">{formatDate(fy.endDate)}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Badge tone={fy.isClosed ? 'neutral' : 'success'}>
                          {fy.isClosed ? 'Closed' : 'Open'}
                        </Badge>
                        {/* Close Year / Reopen buttons hidden from UI (backend kept intact)
                        {!fy.isClosed && can('year.close') && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => setFyActionDialog({ mode: 'close', fy })}
                          >
                            Close Year
                          </Button>
                        )}
                        {fy.isClosed && can('year.reopen') && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setFyActionDialog({ mode: 'reopen', fy })}
                          >
                            Reopen
                          </Button>
                        )}
                        */}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={fyModalOpen}
        onClose={() => setFyModalOpen(false)}
        title="Create Financial Year"
        subtitle="Leave all fields blank to automatically generate the next April–March year."
        size="sm"
      >
        <form onSubmit={handleCustomCreateFy} className="space-y-3">
          {fyError && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {fyError}
            </div>
          )}
          <Input
            label="FY Label (Optional)"
            placeholder="e.g. 2027-28"
            value={fyForm.label}
            onChange={(e) => setFyForm((p) => ({ ...p, label: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Start Date (Optional)"
              type="date"
              value={fyForm.startDate}
              onChange={(e) => setFyForm((p) => ({ ...p, startDate: e.target.value }))}
            />
            <Input
              label="End Date (Optional)"
              type="date"
              value={fyForm.endDate}
              onChange={(e) => setFyForm((p) => ({ ...p, endDate: e.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setFyModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingFy}>
              {savingFy ? 'Creating...' : 'Create FY'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(fyActionDialog)}
        onClose={() => setFyActionDialog(null)}
        loading={savingFy}
        onConfirm={async (text) => {
          setSavingFy(true);
          try {
            if (fyActionDialog.mode === 'close') {
              await dispatch(closeFinancialYearThunk({ id: fyActionDialog.fy.id, note: text || undefined })).unwrap();
              dispatch(pushToast({ type: 'success', title: `FY ${fyActionDialog.fy.label} Closed`, message: 'Closing entry posted to Retained Earnings.' }));
            } else {
              await dispatch(reopenFinancialYearThunk({ id: fyActionDialog.fy.id, reason: text })).unwrap();
              dispatch(pushToast({ type: 'info', title: `FY ${fyActionDialog.fy.label} Reopened`, message: 'Closing entry reversed.' }));
            }
            setFyActionDialog(null);
            loadData();
          } catch (err) {
            dispatch(pushToast({ type: 'error', title: 'Action Failed', message: err?.message }));
          } finally {
            setSavingFy(false);
          }
        }}
        title={
          fyActionDialog?.mode === 'close'
            ? `Close Financial Year ${fyActionDialog?.fy?.label}`
            : `Reopen Financial Year ${fyActionDialog?.fy?.label}`
        }
        message={
          fyActionDialog?.mode === 'close'
            ? 'Closing this financial year posts the year-end P&L transfer to Retained Earnings and locks the year.'
            : 'Provide a reason (min 5 characters) to reopen this financial year and reverse the closing entry.'
        }
        confirmLabel={fyActionDialog?.mode === 'close' ? 'Close Financial Year' : 'Reopen Year'}
        confirmVariant={fyActionDialog?.mode === 'reopen' ? 'danger' : 'primary'}
        requireReason={fyActionDialog?.mode === 'reopen'}
      />
    </Card>
  );
}
