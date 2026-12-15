import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuTrash2, LuEye, LuTriangleAlert, LuCircleCheck } from 'react-icons/lu';
import {
  previewOpeningBalancesThunk,
  postOpeningBalancesThunk,
  fetchAccountingSettingsThunk,
  fetchTrialBalanceThunk,
  fetchAccountsThunk,
} from '@/store/slices/accountingSlice';
import { rupeesStringToPaise } from '@/services/accountingService';
import { pushToast } from '@/store/actions';
import { formatINR, formatDate } from '@/utils/formatters';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function OpeningBalancesModal({ open, onClose }) {
  const dispatch = useDispatch();
  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) || [];
  const accountingSettings = useSelector((state) => state.accounting.accountingSettings);

  const [openingDate, setOpeningDate] = useState('');
  const [extraLines, setExtraLines] = useState([]);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');

  // Only non-control, non-system-bank active accounts can receive manual extraLines
  const eligibleAccounts = ledgerAccounts.filter(
    (a) => a.isActive !== false && a.controlType === 'NONE' && a.code !== '3999'
  );

  const addExtraLine = () => {
    setExtraLines((prev) => [
      ...prev,
      {
        accountId: eligibleAccounts[0]?.id || '',
        side: 'DR',
        amount: '',
        narration: '',
      },
    ]);
  };

  const updateLine = (idx, field, value) => {
    setExtraLines((prev) => prev.map((line, i) => (i === idx ? { ...line, [field]: value } : line)));
  };

  const removeLine = (idx) => {
    setExtraLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildPayload = () => {
    const payload = {};
    if (openingDate) payload.openingDate = openingDate;
    const validExtra = extraLines
      .filter((l) => l.accountId && Number(l.amount) > 0)
      .map((l) => ({
        accountId: l.accountId,
        debit: l.side === 'DR' ? String(Number(l.amount).toFixed(2)) : '0.00',
        credit: l.side === 'CR' ? String(Number(l.amount).toFixed(2)) : '0.00',
        narration: l.narration?.trim() || undefined,
      }));
    if (validExtra.length > 0) payload.extraLines = validExtra;
    return payload;
  };

  const handlePreview = async () => {
    setError('');
    setLoadingPreview(true);
    try {
      const res = await dispatch(previewOpeningBalancesThunk(buildPayload())).unwrap();
      setPreview(res);
    } catch (err) {
      setError(err.message || 'Unable to preview opening balances.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handlePost = async () => {
    setError('');
    setPosting(true);
    try {
      const res = await dispatch(postOpeningBalancesThunk(buildPayload())).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          title: 'Opening Balances Posted',
          message: `Voucher ${res?.entry?.entryNumber || 'OPN'} posted for ${formatDate(res?.openingDate || openingDate)}.`,
        })
      );
      await Promise.allSettled([
        dispatch(fetchAccountingSettingsThunk()),
        dispatch(fetchAccountsThunk({ pageSize: 100 })),
        dispatch(fetchTrialBalanceThunk({})),
      ]);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to post opening balances.');
    } finally {
      setPosting(false);
    }
  };

  const alreadyPostedAt = accountingSettings?.openingBalancesPostedAt || (preview?.alreadyPosted ? 'Posted' : null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Opening Balances Preview & Posting"
      subtitle="Aggregates Party opening balances (Vendors/Customers/Transporters) + Company Banks + any custom ledger lines, balanced via 3999 Opening Balance Equity."
      size="lg"
    >
      <div className="space-y-4">
        {alreadyPostedAt && (
          <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning flex items-center gap-2">
            <LuTriangleAlert className="h-4 w-4 shrink-0" />
            <span>
              Opening balances have already been posted
              {accountingSettings?.openingBalancesPostedAt
                ? ` on ${formatDate(accountingSettings.openingBalancesPostedAt)}`
                : ''}. Re-posting is blocked by the server (use Reverse & re-post if needed).
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <Input
            label="Opening Date (Optional — defaults to FY Start Date)"
            type="date"
            value={openingDate}
            onChange={(e) => setOpeningDate(e.target.value)}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={LuPlus}
              onClick={addExtraLine}
              disabled={Boolean(alreadyPostedAt)}
            >
              Add Custom Ledger Line
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={LuEye}
              onClick={handlePreview}
              disabled={loadingPreview}
            >
              {loadingPreview ? 'Previewing...' : 'Preview Opening Entry'}
            </Button>
          </div>
        </div>

        {extraLines.length > 0 && (
          <div className="rounded-xl border border-border p-3 space-y-2 bg-surface-alt/30">
            <p className="text-xs font-semibold text-main">Extra Ledger Opening Balances (e.g. Cash in Hand, Capital, Stock)</p>
            {extraLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-5">
                  <Select
                    label={idx === 0 ? 'Account' : undefined}
                    value={line.accountId}
                    onChange={(e) => updateLine(idx, 'accountId', e.target.value)}
                    options={eligibleAccounts.map((a) => ({
                      value: a.id,
                      label: `${a.code} — ${a.name}`,
                    }))}
                  />
                </div>
                <div className="col-span-2">
                  <Select
                    label={idx === 0 ? 'Side' : undefined}
                    value={line.side}
                    onChange={(e) => updateLine(idx, 'side', e.target.value)}
                    options={[
                      { value: 'DR', label: 'Dr' },
                      { value: 'CR', label: 'Cr' },
                    ]}
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Amount (₹)' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={line.amount}
                    onChange={(e) => updateLine(idx, 'amount', e.target.value)}
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Note' : undefined}
                    placeholder="Optional"
                    value={line.narration}
                    onChange={(e) => updateLine(idx, 'narration', e.target.value)}
                  />
                </div>
                <div className="col-span-1 flex justify-end pb-1">
                  <button
                    type="button"
                    onClick={() => removeLine(idx)}
                    className="p-1.5 text-muted hover:text-danger cursor-pointer"
                    title="Remove line"
                  >
                    <LuTrash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {preview && (
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="px-4 py-2.5 bg-surface-alt/70 border-b border-border flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-main">
                  Preview for {formatDate(preview.openingDate)} (FY {preview.financialYear})
                </span>
                {preview.problems?.length > 0 ? (
                  <Badge tone="danger">{preview.problems.length} Issue(s)</Badge>
                ) : (
                  <Badge tone="success">Ready to Post</Badge>
                )}
              </div>
              <div className="text-muted num">
                Total Dr: <strong className="text-main">{formatINR(rupeesStringToPaise(preview.totals?.totalDebit))}</strong>
                {' · '}
                Total Cr: <strong className="text-main">{formatINR(rupeesStringToPaise(preview.totals?.totalCredit))}</strong>
              </div>
            </div>

            {preview.problems?.length > 0 && (
              <div className="p-3 bg-danger/10 border-b border-danger/30 text-xs text-danger space-y-1">
                {preview.problems.map((prob, i) => (
                  <div key={i}>• {typeof prob === 'string' ? prob : prob.message || JSON.stringify(prob)}</div>
                ))}
              </div>
            )}

            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt/40 border-b border-border text-muted">
                  <tr>
                    <th className="px-3 py-2 text-left">Account / Party</th>
                    <th className="px-3 py-2 text-left">Narration</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(preview.entriesPlanned || []).map((line, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5 font-medium text-main">
                        {line.accountCode ? `${line.accountCode} · ` : ''}
                        {line.accountName || line.accountId}
                        {line.partyName && (
                          <span className="text-muted font-normal"> ({line.partyName})</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-muted">{line.narration || '—'}</td>
                      <td className="px-3 py-1.5 text-right num">
                        {Number(line.debit) > 0 ? formatINR(rupeesStringToPaise(line.debit)) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right num">
                        {Number(line.credit) > 0 ? formatINR(rupeesStringToPaise(line.credit)) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {preview.openingBalanceEquityResidual && (
              <div className="px-4 py-2 bg-surface-alt/40 border-t border-border flex items-center justify-between text-xs">
                <span className="text-muted">Auto-balancing plug to 3999 Opening Balance Equity:</span>
                <span className="font-semibold text-main num">
                  {formatINR(rupeesStringToPaise(preview.openingBalanceEquityResidual.amount))}{' '}
                  <Badge tone="info">{preview.openingBalanceEquityResidual.side}</Badge>
                </span>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            variant="primary"
            icon={LuCircleCheck}
            onClick={handlePost}
            disabled={
              posting ||
              Boolean(alreadyPostedAt) ||
              (preview && preview.problems?.length > 0)
            }
          >
            {posting ? 'Posting...' : 'Post Opening Balances'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
