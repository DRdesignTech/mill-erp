import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuRefreshCw } from 'react-icons/lu';
import { fetchTrialBalanceThunk } from '@/store/slices/accountingSlice';
import { rupeesStringToPaise } from '@/services/accountingService';
import { selectFinancialStatements } from '@/store/selectors/erpSelectors';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import PrintLayout from '@/components/shared/PrintLayout';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

function getDefaultFyFrom() {
  const now = new Date();
  const y = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-04-01`;
}

export default function FinancialStatementsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const fs = useSelector(selectFinancialStatements);
  const trialBalance = useSelector((state) => state.accounting.trialBalance);
  const loading = useSelector((state) => state.accounting.loading);

  const [tab, setTab] = useState('trial');
  const [rangeMode, setRangeMode] = useState('asOn');
  const [asOnDate, setAsOnDate] = useState(TODAY_ISO);
  const [fromDate, setFromDate] = useState(getDefaultFyFrom);
  const [toDate, setToDate] = useState(TODAY_ISO);
  const [hideZeroAccounts, setHideZeroAccounts] = useState(true);

  const loadTrialBalance = () => {
    const params =
      rangeMode === 'range'
        ? { from: fromDate, to: toDate }
        : { asOn: asOnDate };
    dispatch(fetchTrialBalanceThunk(params));
  };

  useEffect(() => {
    loadTrialBalance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeMode, asOnDate, fromDate, toDate]);

  const isTrialBalanced = trialBalance ? Boolean(trialBalance.isBalanced) : fs.isBalanced && fs.balanceSheetTallies;

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Trial Balance, Profit & Loss & Balance Sheet"
          subtitle="Live financial statements derived strictly from double-entry ledger postings"
          badge={
            <Badge tone={isTrialBalanced ? 'success' : 'danger'}>
              {isTrialBalanced
                ? 'Trial Balance Balanced'
                : `Out of Balance (${trialBalance?.difference || 'Check'})`}
            </Badge>
          }
        />
        <Tabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { key: 'trial', label: 'Trial Balance (Live)' },
            { key: 'pnl', label: 'Profit & Loss Statement' },
            { key: 'bs', label: 'Balance Sheet' },
          ]}
        />
      </div>

      {tab === 'trial' && (
        <>
          <Card className="no-print">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-40">
                <Select
                  label="Period Mode"
                  value={rangeMode}
                  onChange={(e) => setRangeMode(e.target.value)}
                  options={[
                    { value: 'asOn', label: 'As On Date' },
                    { value: 'range', label: 'Custom Range' },
                  ]}
                />
              </div>
              {rangeMode === 'asOn' ? (
                <Input
                  label="As On Date"
                  type="date"
                  value={asOnDate}
                  onChange={(e) => setAsOnDate(e.target.value)}
                />
              ) : (
                <>
                  <Input
                    label="From Date"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                  />
                  <Input
                    label="To Date"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                  />
                </>
              )}
              <div className="pb-1">
                <label className="flex items-center gap-2 text-xs text-main font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideZeroAccounts}
                    onChange={(e) => setHideZeroAccounts(e.target.checked)}
                    className="h-4 w-4 accent-truffle"
                  />
                  Hide zero-activity accounts
                </label>
                <p className="text-[11px] font-medium text-amber-700 mt-0.5 pl-6">
                  Uncheck to view accounts/groups with ₹0.00 balance &amp; no activity.
                </p>
              </div>
              <div className="ml-auto pb-0.5">
                <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={loadTrialBalance} disabled={loading}>
                  Refresh
                </Button>
              </div>
            </div>
          </Card>

          <PrintLayout
            documentTitle="Trial Balance"
            voucherNumber={
              trialBalance
                ? `${formatDate(trialBalance.from)} TO ${formatDate(trialBalance.asOn)}`
                : `AS ON ${formatDate(asOnDate)}`
            }
          >
            {trialBalance?.groups ? (
              <table className="w-full text-xs print:text-[10px] border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-left align-middle w-16">Code</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-left align-middle">Account Head</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-right align-middle">Opening Balance</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-right align-middle">Period Debit (₹)</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-right align-middle">Period Credit (₹)</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-right align-middle">Closing Debit (₹)</th>
                    <th className="border border-border px-2 py-2 print:px-1.5 text-right align-middle">Closing Credit (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {trialBalance.groups.map((grp) => {
                    const visibleAccounts = hideZeroAccounts
                      ? grp.accounts.filter(
                          (a) =>
                            Number(a.openingBalance?.amount || 0) > 0 ||
                            Number(a.periodDebit || 0) > 0 ||
                            Number(a.periodCredit || 0) > 0 ||
                            Number(a.closingDebit || 0) > 0 ||
                            Number(a.closingCredit || 0) > 0
                        )
                      : grp.accounts;

                    if (visibleAccounts.length === 0) return null;

                    return [
                      <tr key={`grp-${grp.groupId}`} className="bg-surface-alt/60 font-semibold">
                        <td colSpan={7} className="border border-border p-2 text-main">
                          {grp.groupCode} · {grp.groupName}{' '}
                          <span className="text-[11px] font-normal text-muted">({grp.nature})</span>
                        </td>
                      </tr>,
                      ...visibleAccounts.map((acc) => (
                        <tr key={acc.accountId} className="hover:bg-surface-alt/20">
                          <td className="border border-border p-2 tabular-nums-slashed text-muted">
                            {acc.code}
                          </td>
                          <td className="border border-border p-2 font-medium">
                            <button
                              type="button"
                              onClick={() => navigate(`/accounting/ledgers?accountId=${acc.accountId}`)}
                              className="text-left hover:text-accent hover:underline cursor-pointer"
                            >
                              {acc.name}
                            </button>
                          </td>
                          <td className="border border-border p-2 text-right tabular-nums-slashed text-muted">
                            {Number(acc.openingBalance?.amount || 0) > 0
                              ? `${formatINR(rupeesStringToPaise(acc.openingBalance.amount))} ${acc.openingBalance.side}`
                              : '—'}
                          </td>
                          <td className="border border-border p-2 text-right tabular-nums-slashed">
                            {Number(acc.periodDebit) > 0
                              ? formatINR(rupeesStringToPaise(acc.periodDebit))
                              : '—'}
                          </td>
                          <td className="border border-border p-2 text-right tabular-nums-slashed">
                            {Number(acc.periodCredit) > 0
                              ? formatINR(rupeesStringToPaise(acc.periodCredit))
                              : '—'}
                          </td>
                          <td className="border border-border p-2 text-right tabular-nums-slashed font-medium">
                            {Number(acc.closingDebit) > 0
                              ? formatINR(rupeesStringToPaise(acc.closingDebit))
                              : '—'}
                          </td>
                          <td className="border border-border p-2 text-right tabular-nums-slashed font-medium">
                            {Number(acc.closingCredit) > 0
                              ? formatINR(rupeesStringToPaise(acc.closingCredit))
                              : '—'}
                          </td>
                        </tr>
                      )),
                    ];
                  })}
                </tbody>
                <tfoot
                  className={`font-bold text-xs sm:text-sm ${
                    trialBalance.isBalanced
                      ? 'bg-[#388E3C]/15 text-[#1B5E20]'
                      : 'bg-[#B71C1C]/10 text-[#B71C1C]'
                  }`}
                >
                  <tr>
                    <td colSpan={3} className="border border-border p-2.5 text-right">
                      Grand Total {trialBalance.isBalanced ? '(Matched)' : `(Diff: ₹${trialBalance.difference})`}
                    </td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">
                      {formatINR(rupeesStringToPaise(trialBalance.totals?.periodDebit))}
                    </td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">
                      {formatINR(rupeesStringToPaise(trialBalance.totals?.periodCredit))}
                    </td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">
                      {formatINR(rupeesStringToPaise(trialBalance.totals?.closingDebit))}
                    </td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">
                      {formatINR(rupeesStringToPaise(trialBalance.totals?.closingCredit))}
                    </td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <table className="w-full text-xs border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border p-2 text-left align-middle whitespace-nowrap">Code</th>
                    <th className="border border-border p-2 text-left align-middle whitespace-nowrap">Account Head</th>
                    <th className="border border-border p-2 text-left align-middle whitespace-nowrap">Group</th>
                    <th className="border border-border p-2 text-right align-middle whitespace-nowrap">Closing Debit (₹)</th>
                    <th className="border border-border p-2 text-right align-middle whitespace-nowrap">Closing Credit (₹)</th>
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
                <tfoot className="bg-[#388E3C]/15 text-[#1B5E20] font-bold text-sm">
                  <tr>
                    <td colSpan={3} className="border border-border p-2.5 text-right">Grand Total</td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(fs.sumDr)}</td>
                    <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(fs.sumCr)}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </PrintLayout>
        </>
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
