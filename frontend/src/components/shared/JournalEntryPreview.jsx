import { useSelector } from 'react-redux';
import { formatINR } from '@/utils/formatters';
import Card from '@/components/ui/Card';

function toPlainLabel(rawName = '', isDebit = false) {
  const name = String(rawName || '').trim();
  const payableMatch = name.match(/^Accounts Payable\s*\((.+)\)$/i);
  if (payableMatch) {
    return {
      title: `To Pay to ${payableMatch[1]}`,
      hint: isDebit ? 'Reduces amount owed to vendor' : 'Amount owed to vendor (Accounts Payable)',
    };
  }
  const receivableMatch = name.match(/^Accounts Receivable\s*\((.+)\)$/i);
  if (receivableMatch) {
    return {
      title: `To Receive from ${receivableMatch[1]}`,
      hint: isDebit ? 'Amount customer owes us (Accounts Receivable)' : 'Payment received from customer',
    };
  }
  if (/^Purchases? Account$/i.test(name)) {
    return { title: 'Goods Purchased', hint: 'Cost of goods bought (Purchases Account)' };
  }
  if (/^Purchase Returns?$/i.test(name)) {
    return { title: 'Goods Returned to Vendor', hint: 'Reduces purchase cost (Purchase Returns)' };
  }
  if (/^Sales( Revenue| Account)?$/i.test(name)) {
    return { title: 'Sales Amount', hint: 'Revenue billed to customer (Sales Account)' };
  }
  if (/^Sales Returns?$/i.test(name)) {
    return { title: 'Goods Returned by Customer', hint: 'Reduces sales amount (Sales Returns)' };
  }
  if (/^Output\s+(CGST|SGST|IGST)/i.test(name)) {
    return { title: `Tax Collected (${name.replace(/^Output\s+/i, '')})`, hint: 'GST charged on sale' };
  }
  if (/^Input\s+(CGST|SGST|IGST)/i.test(name)) {
    return { title: `Tax Credit (${name.replace(/^Input\s+/i, '')})`, hint: 'GST paid on purchase' };
  }
  if (/cash/i.test(name)) {
    return { title: name, hint: isDebit ? 'Cash added' : 'Cash paid out' };
  }
  if (/bank/i.test(name)) {
    return { title: name, hint: isDebit ? 'Money received in bank' : 'Money paid from bank' };
  }
  return { title: name || 'Account Entry', hint: '' };
}

export default function JournalEntryPreview({ entries = [], title = 'Accounting Summary' }) {
  const accounts = useSelector((state) => state.accounting.accounts);
  if (!entries.length) {
    return (
      <Card title={title}>
        <p className="text-xs text-muted">
          The accounting summary will appear automatically once this voucher is approved.
        </p>
      </Card>
    );
  }

  const totalDr = entries.reduce((s, e) => s + (Number(e.debitPaise) || 0), 0);
  const totalCr = entries.reduce((s, e) => s + (Number(e.creditPaise) || 0), 0);
  const isBalanced = totalDr === totalCr;

  return (
    <Card
      title={title}
      subtitle="Simple breakdown of how this voucher affects your accounts"
      action={
        isBalanced ? (
          <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-[10px] font-semibold text-success">
            Balanced ✓
          </span>
        ) : null
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border text-muted">
              <th className="py-2 text-left font-semibold">What Happened</th>
              <th className="py-2 text-right font-semibold">
                Debit (₹)
                <span className="block text-[10px] font-normal text-muted/80">Cost / Received</span>
              </th>
              <th className="py-2 text-right font-semibold">
                Credit (₹)
                <span className="block text-[10px] font-normal text-muted/80">Payable / Income</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {entries.map((e, i) => {
              const acc = accounts.find((a) => a.id === e.accountId);
              const rawName = e.accountName || acc?.name || e.accountId;
              const isDebit = Number(e.debitPaise) > 0;
              const { title: plainTitle, hint } = toPlainLabel(rawName, isDebit);
              return (
                <tr key={i}>
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-main">{plainTitle}</p>
                    {hint && <p className="text-[10.5px] text-muted mt-0.5">{hint}</p>}
                  </td>
                  <td className="py-2.5 text-right tabular-nums-slashed font-medium text-main whitespace-nowrap">
                    {e.debitPaise > 0 ? formatINR(e.debitPaise) : '—'}
                  </td>
                  <td className="py-2.5 text-right tabular-nums-slashed font-medium text-main whitespace-nowrap">
                    {e.creditPaise > 0 ? formatINR(e.creditPaise) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-border font-bold">
            <tr>
              <td className="py-2 text-main">Total</td>
              <td className="py-2 text-right tabular-nums-slashed">{formatINR(totalDr)}</td>
              <td className="py-2 text-right tabular-nums-slashed">{formatINR(totalCr)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
