import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuCircleCheck, LuLink, LuDownload } from 'react-icons/lu';
import { approveBankMatchThunk } from '@/store/thunks/bankReconciliationThunks';
import { customersSelectors, vendorsSelectors } from '@/store/slices/mastersSlice';
import { formatINR, formatDate } from '@/utils/formatters';
import { exportToCsv } from '@/utils/exportUtils';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';

export default function BankReconcilePage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const statement = useSelector((state) => state.accounting.bankStatements.find((s) => s.id === id));
  const receipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.status !== 'Cancelled'));
  const payments = useSelector((state) => state.salesFinance.payments.filter((p) => p.status !== 'Cancelled'));
  const invoices = useSelector((state) => state.salesFinance.invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled'));
  const customersMap = useSelector(customersSelectors.selectEntities);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [manualRow, setManualRow] = useState(null);
  const [manualVoucher, setManualVoucher] = useState('');
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const c = { ALL: 0, Matched: 0, Suggested: 0, Unmatched: 0, Duplicate: 0 };
    (statement?.rows || []).forEach((r) => {
      c.ALL += 1;
      if (c[r.status] !== undefined) c[r.status] += 1;
    });
    return c;
  }, [statement]);

  const visibleRows = useMemo(() => {
    if (!statement) return [];
    return statusFilter === 'ALL' ? statement.rows : statement.rows.filter((r) => r.status === statusFilter);
  }, [statement, statusFilter]);

  if (!statement) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Bank statement not found.</p>
        <Button className="mt-3" onClick={() => navigate('/bank/statements')}>Back</Button>
      </div>
    );
  }

  const candidateOptions = [
    ...receipts.map((r) => ({
      value: `receipt:${r.id}`,
      label: `${r.receiptNumber} — ${customersMap[r.customerId]?.name || ''} (${formatINR(r.amountPaise)})`,
      matchedType: 'receipt',
      matchedId: r.id,
      matchedVoucherNumber: r.receiptNumber,
      suggestedPartyName: customersMap[r.customerId]?.name || '',
    })),
    ...invoices.map((i) => ({
      value: `invoice:${i.id}`,
      label: `${i.invoiceNumber} — ${customersMap[i.customerId]?.name || ''} (${formatINR(i.grandTotalPaise)})`,
      matchedType: 'invoice',
      matchedId: i.id,
      matchedVoucherNumber: i.invoiceNumber,
      suggestedPartyName: customersMap[i.customerId]?.name || '',
    })),
    ...payments.map((p) => ({
      value: `payment:${p.id}`,
      label: `${p.voucherNumber} — ${vendorsMap[p.partyId]?.name || ''} (${formatINR(p.amountPaise)})`,
      matchedType: 'payment',
      matchedId: p.id,
      matchedVoucherNumber: p.voucherNumber,
      suggestedPartyName: vendorsMap[p.partyId]?.name || '',
    })),
  ];

  const handleApproveRow = async (row) => {
    setBusy(true);
    try {
      await dispatch(
        approveBankMatchThunk({
          statementId: statement.id,
          rowId: row.id,
          matchedType: row.matchedType,
          matchedId: row.matchedId,
          matchedVoucherNumber: row.matchedVoucherNumber,
          suggestedPartyName: row.suggestedPartyName,
        })
      ).unwrap();
    } finally {
      setBusy(false);
    }
  };

  const handleManualSave = async (e) => {
    e.preventDefault();
    const opt = candidateOptions.find((o) => o.value === manualVoucher);
    if (!opt || !manualRow) return;
    setBusy(true);
    try {
      await dispatch(
        approveBankMatchThunk({
          statementId: statement.id,
          rowId: manualRow.id,
          matchedType: opt.matchedType,
          matchedId: opt.matchedId,
          matchedVoucherNumber: opt.matchedVoucherNumber,
          suggestedPartyName: opt.suggestedPartyName,
        })
      ).unwrap();
      setManualRow(null);
    } finally {
      setBusy(false);
    }
  };

  const exportReport = () => {
    exportToCsv(
      `reconciliation-${statement.id}.csv`,
      [
        { key: 'date', label: 'Date' },
        { key: 'description', label: 'Bank Description' },
        { key: 'reference', label: 'UTR/RRN' },
        { key: 'debitPaise', label: 'Debit (INR)', exportValue: (r) => (r.debitPaise / 100).toFixed(2) },
        { key: 'creditPaise', label: 'Credit (INR)', exportValue: (r) => (r.creditPaise / 100).toFixed(2) },
        { key: 'status', label: 'Status' },
        { key: 'matchedVoucherNumber', label: 'Matched Voucher' },
      ],
      statement.rows,
      true
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Bank Reconciliation — ${statement.fileName}`}
        subtitle={`${statement.bankName} • Period ${formatDate(statement.periodFrom)} to ${formatDate(statement.periodTo)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/bank/statements')}>Back</Button>
            <Button variant="secondary" size="sm" icon={LuDownload} onClick={exportReport}>Reconciliation Report</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Matched" value={counts.Matched} tone="success" />
        <StatCard label="Suggested Matches" value={counts.Suggested} tone="warning" />
        <StatCard label="Unmatched" value={counts.Unmatched} tone="info" />
        <StatCard label="Flagged Duplicates" value={counts.Duplicate} tone="danger" />
      </div>

      <div className="flex flex-wrap gap-2">
        {['ALL', 'Suggested', 'Unmatched', 'Matched', 'Duplicate'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
              statusFilter === st ? 'bg-secondary text-secondary-fg border-secondary font-bold' : 'bg-surface text-main border-border'
            }`}
          >
            {st} ({counts[st]})
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-surface overflow-x-auto shadow-xs">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-surface-alt border-b border-border">
            <tr>
              <th className="p-2.5 text-left">Date</th>
              <th className="p-2.5 text-left">Bank Description &amp; Reference</th>
              <th className="p-2.5 text-right">Debit (₹)</th>
              <th className="p-2.5 text-right">Credit (₹)</th>
              <th className="p-2.5 text-left">Status</th>
              <th className="p-2.5 text-left">Suggested / Matched Voucher &amp; Reason</th>
              <th className="p-2.5 text-left">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {visibleRows.map((row) => (
              <tr key={row.id} className={row.status === 'Duplicate' ? 'bg-danger-soft/20' : row.status === 'Suggested' ? 'bg-warning-soft/20' : ''}>
                <td className="p-2.5 whitespace-nowrap">{formatDate(row.date)}</td>
                <td className="p-2.5">
                  <p className="font-medium text-main">{row.description}</p>
                  <p className="text-[11px] text-muted tabular-nums-slashed">Ref: {row.reference || '—'}</p>
                </td>
                <td className="p-2.5 text-right tabular-nums-slashed">{row.debitPaise ? formatINR(row.debitPaise) : '—'}</td>
                <td className="p-2.5 text-right tabular-nums-slashed font-bold text-success">{row.creditPaise ? formatINR(row.creditPaise) : '—'}</td>
                <td className="p-2.5"><Badge status={row.status} /></td>
                <td className="p-2.5 max-w-xs">
                  {row.matchedVoucherNumber && (
                    <p className="font-bold text-main">
                      {row.matchedVoucherNumber} {row.suggestedPartyName ? `• ${row.suggestedPartyName}` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-muted">{row.matchReason}</p>
                </td>
                <td className="p-2.5">
                  {can('bank.approve') && (
                    <div className="flex flex-wrap gap-1">
                      {row.status === 'Suggested' && (
                        <Button size="xs" icon={LuCircleCheck} loading={busy} onClick={() => handleApproveRow(row)}>
                          Approve Match
                        </Button>
                      )}
                      {row.status !== 'Matched' && (
                        <Button
                          size="xs"
                          variant="outline"
                          icon={LuLink}
                          onClick={() => {
                            setManualRow(row);
                            setManualVoucher(candidateOptions[0]?.value || '');
                          }}
                        >
                          Manual Match
                        </Button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={Boolean(manualRow)} onClose={() => setManualRow(null)} title="Manual Bank Match" size="md">
        <form onSubmit={handleManualSave} className="space-y-3">
          {manualRow && (
            <div className="rounded bg-surface-alt p-3 text-xs">
              <p className="font-bold">{manualRow.description}</p>
              <p className="text-muted mt-1">
                {manualRow.creditPaise ? `Credit ${formatINR(manualRow.creditPaise)}` : `Debit ${formatINR(manualRow.debitPaise)}`} • Ref {manualRow.reference}
              </p>
            </div>
          )}
          <Select
            label="Link to ERP Voucher"
            required
            value={manualVoucher}
            onChange={(e) => setManualVoucher(e.target.value)}
            options={candidateOptions.map((o) => ({ value: o.value, label: o.label }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setManualRow(null)}>Cancel</Button>
            <Button type="submit" loading={busy}>Approve Match</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
