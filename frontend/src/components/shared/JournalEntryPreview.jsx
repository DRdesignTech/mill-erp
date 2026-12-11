import { useSelector } from 'react-redux';
import { formatINR } from '@/utils/formatters';
import Card from '@/components/ui/Card';

export default function JournalEntryPreview({ entries = [], title = 'Automatic Accounting Entry (Read-Only)' }) {
  const accounts = useSelector((state) => state.accounting.accounts);
  if (!entries.length) {
    return (
      <Card title={title}>
        <p className="text-xs text-muted">Accounting entry is generated automatically once this voucher is approved/issued.</p>
      </Card>
    );
  }

  const totalDr = entries.reduce((s, e) => s + (Number(e.debitPaise) || 0), 0);
  const totalCr = entries.reduce((s, e) => s + (Number(e.creditPaise) || 0), 0);

  return (
    <Card title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border text-muted">
              <th className="py-1.5 text-left">Account Ledger</th>
              <th className="py-1.5 text-right">Debit (₹)</th>
              <th className="py-1.5 text-right">Credit (₹)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {entries.map((e, i) => {
              const acc = accounts.find((a) => a.id === e.accountId);
              return (
                <tr key={i}>
                  <td className="py-2 text-main">
                    {e.accountName || acc?.name || e.accountId}
                  </td>
                  <td className="py-2 text-right tabular-nums-slashed font-medium">
                    {e.debitPaise > 0 ? formatINR(e.debitPaise) : '—'}
                  </td>
                  <td className="py-2 text-right tabular-nums-slashed font-medium">
                    {e.creditPaise > 0 ? formatINR(e.creditPaise) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-border font-bold">
            <tr>
              <td className="py-1.5 text-main">Total</td>
              <td className="py-1.5 text-right tabular-nums-slashed">{formatINR(totalDr)}</td>
              <td className="py-1.5 text-right tabular-nums-slashed">{formatINR(totalCr)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
