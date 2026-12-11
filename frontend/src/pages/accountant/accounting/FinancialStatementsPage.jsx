import { useState } from 'react';
import { useSelector } from 'react-redux';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { formatINR } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import PrintLayout from '@/components/shared/PrintLayout';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';

export default function FinancialStatementsPage() {
  const fs = useSelector(selectFinancialStatements);
  const [tab, setTab] = useState('trial');

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Trial Balance, Profit & Loss & Balance Sheet"
          subtitle="Live financial statements derived strictly from double-entry ledger postings (FY 2026-27)"
          badge={
            <Badge status={fs.isBalanced && fs.balanceSheetTallies ? 'Approved' : 'Error'}>
              {fs.isBalanced ? 'Trial Balance Balanced' : 'Out of Balance'}
            </Badge>
          }
        />
        <Tabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { key: 'trial', label: 'Trial Balance' },
            { key: 'pnl', label: 'Profit & Loss Statement' },
            { key: 'bs', label: 'Balance Sheet' },
          ]}
        />
      </div>

      {tab === 'trial' && (
        <PrintLayout documentTitle="Trial Balance (FY 2026-27)" voucherNumber="AS ON 04-12-2026">
          <table className="w-full text-xs border-collapse border border-border">
            <thead className="bg-surface-alt">
              <tr>
                <th className="border border-border p-2 text-left">Code</th>
                <th className="border border-border p-2 text-left">Account Head</th>
                <th className="border border-border p-2 text-left">Group</th>
                <th className="border border-border p-2 text-right">Closing Debit (₹)</th>
                <th className="border border-border p-2 text-right">Closing Credit (₹)</th>
              </tr>
            </thead>
            <tbody>
              {fs.trialRows.map((r) => (
                <tr key={r.id}>
                  <td className="border border-border p-2 tabular-nums-slashed text-muted">{r.code}</td>
                  <td className="border border-border p-2 font-medium">{r.name}</td>
                  <td className="border border-border p-2 text-muted">{r.group}</td>
                  <td className="border border-border p-2 text-right tabular-nums-slashed">
                    {r.closingDebitPaise ? formatINR(r.closingDebitPaise) : '—'}
                  </td>
                  <td className="border border-border p-2 text-right tabular-nums-slashed">
                    {r.closingCreditPaise ? formatINR(r.closingCreditPaise) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-surface-alt font-bold text-sm">
              <tr>
                <td colSpan={3} className="border border-border p-2.5 text-right">Grand Total</td>
                <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(fs.sumDr)}</td>
                <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(fs.sumCr)}</td>
              </tr>
            </tfoot>
          </table>
        </PrintLayout>
      )}

      {tab === 'pnl' && (
        <PrintLayout documentTitle="Profit & Loss Statement" voucherNumber="01-04-2026 TO 04-12-2026">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card title="Expenses & Direct Costs (Dr)">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-border/50">
                  {fs.expenseRows.map((r) => {
                    const amt = r.closingDebitPaise - r.closingCreditPaise;
                    return (
                      <tr key={r.id}>
                        <td className="py-2">{r.name}</td>
                        <td className="py-2 text-right tabular-nums-slashed font-medium">{formatINR(amt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-border font-bold">
                  <tr>
                    <td className="py-2">Total Expenses</td>
                    <td className="py-2 text-right tabular-nums-slashed">{formatINR(fs.totalExpensePaise)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>

            <Card title="Income & Revenue (Cr)">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-border/50">
                  {fs.incomeRows.map((r) => {
                    const amt = r.closingCreditPaise - r.closingDebitPaise;
                    return (
                      <tr key={r.id}>
                        <td className="py-2">{r.name}</td>
                        <td className="py-2 text-right tabular-nums-slashed font-medium">{formatINR(amt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-border font-bold">
                  <tr>
                    <td className="py-2">Total Income</td>
                    <td className="py-2 text-right tabular-nums-slashed">{formatINR(fs.totalIncomePaise)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>
          </div>
          <div className="mt-4 rounded-lg border border-border bg-surface-alt p-4 flex items-center justify-between text-sm font-bold">
            <span>{fs.netProfitPaise >= 0 ? 'Net Profit (Transferred to Balance Sheet)' : 'Net Loss'}</span>
            <span className={`tabular-nums-slashed ${fs.netProfitPaise >= 0 ? 'text-success' : 'text-danger'}`}>
              {formatINR(fs.netProfitPaise)}
            </span>
          </div>
        </PrintLayout>
      )}

      {tab === 'bs' && (
        <PrintLayout documentTitle="Balance Sheet" voucherNumber="AS ON 04-12-2026">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card title="Liabilities & Partners' Equity">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-border/50">
                  {[...fs.liabilityRows, ...fs.equityRows].map((r) => {
                    const amt = r.closingCreditPaise - r.closingDebitPaise;
                    return (
                      <tr key={r.id}>
                        <td className="py-2">{r.name}</td>
                        <td className="py-2 text-right tabular-nums-slashed font-medium">{formatINR(amt)}</td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td className="py-2 font-medium text-accent">Current Period Net Profit / (Loss)</td>
                    <td className="py-2 text-right tabular-nums-slashed font-bold">{formatINR(fs.netProfitPaise)}</td>
                  </tr>
                </tbody>
                <tfoot className="border-t-2 border-border font-bold text-sm">
                  <tr>
                    <td className="py-2">Total Liabilities &amp; Equity</td>
                    <td className="py-2 text-right tabular-nums-slashed">{formatINR(fs.totalLiabilitiesAndEquityPaise)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>

            <Card title="Assets">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-border/50">
                  {fs.assetRows.map((r) => {
                    const amt = r.closingDebitPaise - r.closingCreditPaise;
                    return (
                      <tr key={r.id}>
                        <td className="py-2">{r.name}</td>
                        <td className="py-2 text-right tabular-nums-slashed font-medium">{formatINR(amt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-border font-bold text-sm">
                  <tr>
                    <td className="py-2">Total Assets</td>
                    <td className="py-2 text-right tabular-nums-slashed">{formatINR(fs.totalAssetsPaise)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>
          </div>
          <div className="mt-4 flex justify-end">
            <Badge status={fs.balanceSheetTallies ? 'Approved' : 'Error'}>
              {fs.balanceSheetTallies ? 'Balance Sheet Tallies (Assets = Liabilities + Equity)' : 'Mismatch'}
            </Badge>
          </div>
        </PrintLayout>
      )}
    </div>
  );
}
