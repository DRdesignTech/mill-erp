import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuRefreshCw, LuTriangleAlert, LuSave, LuSparkles } from 'react-icons/lu';
import {
  fetchTrialBalanceThunk,
  fetchProfitAndLossThunk,
  fetchProfitAndLossDrilldownThunk,
  fetchBalanceSheetThunk,
  suggestStockValuationThunk,
  fetchStockValuationsThunk,
  createStockValuationThunk,
  fetchGstSalesRegisterThunk,
  fetchGstPurchaseRegisterThunk,
  fetchGstHsnSummaryThunk,
  fetchGstSummaryThunk,
} from '@/store/slices/accountingSlice';
import { accountingService, rupeesStringToPaise } from '@/services/accountingService';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FullAccountsPackButton from '@/components/shared/FullAccountsPackButton';
import Tabs from '@/components/ui/Tabs';
import PrintLayout from '@/components/shared/PrintLayout';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';

function getDefaultFyFrom() {
  const now = new Date();
  const y = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-04-01`;
}

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

export default function FinancialStatementsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const trialBalance = useSelector((state) => state.accounting.trialBalance);
  const profitAndLoss = useSelector((state) => state.accounting.profitAndLoss);
  const pnlDrilldown = useSelector((state) => state.accounting.pnlDrilldown);
  const balanceSheet = useSelector((state) => state.accounting.balanceSheet);
  const stockValuations = useSelector((state) => state.accounting.stockValuations) || [];
  const stockSuggestion = useSelector((state) => state.accounting.stockValuationSuggestion);
  const gstSales = useSelector((state) => state.accounting.gstSalesRegister);
  const gstPurchases = useSelector((state) => state.accounting.gstPurchaseRegister);
  const gstHsn = useSelector((state) => state.accounting.gstHsnSummary);
  const gstSummary = useSelector((state) => state.accounting.gstSummary);
  const loading = useSelector((state) => state.accounting.reportsLoading);

  const [tab, setTab] = useState('trial'); // 'trial' | 'pnl' | 'bs' | 'valuation' | 'gst'
  const [gstSubTab, setGstSubTab] = useState('summary'); // 'summary' | 'sales' | 'purchases' | 'hsn'
  const [rangeMode, setRangeMode] = useState('asOn');
  const [asOnDate, setAsOnDate] = useState(todayCalendarIso);
  const [fromDate, setFromDate] = useState(getDefaultFyFrom);
  const [toDate, setToDate] = useState(todayCalendarIso);
  const [hideZeroAccounts, setHideZeroAccounts] = useState(true);
  const [includeClosing, setIncludeClosing] = useState(false);

  const [drillAccount, setDrillAccount] = useState(null);
  const [valDetail, setValDetail] = useState(null);
  const [rateOverrides, setRateOverrides] = useState({});
  const [valNotes, setValNotes] = useState('');
  const [valSaving, setValSaving] = useState(false);

  const valLines = useMemo(
    () =>
      (stockSuggestion?.lines || []).map((l) => ({
        productId: l.productId,
        productCode: l.productCode,
        productName: l.productName,
        quantityKg: l.quantityKg,
        ratePerKg: rateOverrides[l.productId] ?? l.ratePerKg ?? l.suggestedRatePerKg ?? '0.00',
      })),
    [stockSuggestion, rateOverrides]
  );

  const loadActiveTab = () => {
    const closingStr = includeClosing ? 'true' : 'false';
    if (tab === 'trial') {
      const params =
        rangeMode === 'range'
          ? { from: fromDate, to: toDate, includeClosing: closingStr, hideZero: hideZeroAccounts ? 'true' : 'false' }
          : { asOn: asOnDate, includeClosing: closingStr, hideZero: hideZeroAccounts ? 'true' : 'false' };
      dispatch(fetchTrialBalanceThunk(params));
    } else if (tab === 'pnl') {
      dispatch(fetchProfitAndLossThunk({ from: fromDate, to: toDate, includeClosing: closingStr }));
    } else if (tab === 'bs') {
      dispatch(fetchBalanceSheetThunk({ asOn: asOnDate, includeClosing: closingStr }));
    } else if (tab === 'valuation') {
      dispatch(fetchStockValuationsThunk({ pageSize: 50 }));
      dispatch(suggestStockValuationThunk({ asOn: asOnDate }));
    } else if (tab === 'gst') {
      const q = { from: fromDate, to: toDate, pageSize: 100 };
      if (gstSubTab === 'summary') dispatch(fetchGstSummaryThunk(q));
      if (gstSubTab === 'sales') dispatch(fetchGstSalesRegisterThunk(q));
      if (gstSubTab === 'purchases') dispatch(fetchGstPurchaseRegisterThunk(q));
      if (gstSubTab === 'hsn') dispatch(fetchGstHsnSummaryThunk(q));
    }
  };

  useEffect(() => {
    loadActiveTab();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, gstSubTab, rangeMode, asOnDate, fromDate, toDate, includeClosing, hideZeroAccounts]);

  const openDrilldown = (account) => {
    setDrillAccount(account);
    dispatch(
      fetchProfitAndLossDrilldownThunk({
        accountId: account.accountId,
        from: fromDate,
        to: toDate,
        includeClosing: includeClosing ? 'true' : 'false',
        pageSize: 50,
      })
    );
  };

  const handleSaveValuation = async () => {
    if (!valLines.length) return;
    setValSaving(true);
    try {
      await dispatch(
        createStockValuationThunk({
          asOnDate,
          method: 'WEIGHTED_AVERAGE',
          notes: valNotes.trim() || null,
          lines: valLines.map((l) => ({
            productId: l.productId,
            quantityKg: l.quantityKg,
            ratePerKg: l.ratePerKg,
          })),
        })
      ).unwrap();
      dispatch(pushToast({ type: 'success', title: 'Stock Valuation Saved', message: `Snapshot saved as on ${formatDate(asOnDate)}` }));
      dispatch(fetchStockValuationsThunk({ pageSize: 50 }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Failed to save valuation', message: err?.message }));
    } finally {
      setValSaving(false);
    }
  };

  const isTrialBalanced = trialBalance ? Boolean(trialBalance.isBalanced) : true;
  const pnlPrimary = profitAndLoss?.primary || profitAndLoss;
  const bsData = balanceSheet;

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Profit & Business Summary"
          subtitle="Easy-to-read summary of profit, what you own, what you owe, and godown stock value"
          badge={
            tab === 'trial' ? (
              <Badge tone={isTrialBalanced ? 'success' : 'danger'}>
                {isTrialBalanced ? 'All Books Match ✓' : `Mismatch (₹${trialBalance?.difference || 'Check'})`}
              </Badge>
            ) : tab === 'bs' && bsData ? (
              <Badge tone={bsData.isBalanced ? 'success' : 'danger'}>
                {bsData.isBalanced ? 'Totals Match ✓' : `Diff ₹${bsData.difference}`}
              </Badge>
            ) : null
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={loadActiveTab} loading={loading}>
                Refresh
              </Button>
              <FullAccountsPackButton size="sm" />
            </div>
          }
        />
        <Tabs
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { key: 'trial', label: 'All Balances Check' },
            { key: 'pnl', label: 'Profit & Loss' },
            { key: 'bs', label: 'What You Own vs Owe' },
            { key: 'valuation', label: 'Stock Value' },
            // Hidden from UI (optional/unconfirmed in SOW) — backend kept intact
            // { key: 'gst', label: 'GST Registers' },
          ]}
        />
      </div>

      {/* Period Filter Card */}
      <Card className="no-print">
        <div className="flex flex-wrap items-end gap-3">
          {tab === 'trial' && (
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
          )}
          {((tab === 'trial' && rangeMode === 'asOn') || tab === 'bs' || tab === 'valuation') && (
            <Input label="As On Date" type="date" value={asOnDate} onChange={(e) => setAsOnDate(e.target.value)} />
          )}
          {((tab === 'trial' && rangeMode === 'range') || tab === 'pnl' || tab === 'gst') && (
            <>
              <Input label="From Date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <Input label="To Date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </>
          )}
          {tab === 'trial' && (
            <label className="flex items-center gap-2 text-xs text-muted pb-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideZeroAccounts}
                onChange={(e) => setHideZeroAccounts(e.target.checked)}
                className="h-4 w-4 accent-truffle"
              />
              Hide zero-activity accounts
            </label>
          )}
          {(tab === 'trial' || tab === 'pnl' || tab === 'bs') && (
            <label className="flex items-center gap-2 text-xs text-muted pb-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeClosing}
                onChange={(e) => setIncludeClosing(e.target.checked)}
                className="h-4 w-4 accent-truffle"
              />
              Include Closing Entries
            </label>
          )}
        </div>
      </Card>

      {/* TAB 1: TRIAL BALANCE */}
      {tab === 'trial' && (
        <PrintLayout
          documentTitle="Trial Balance"
          voucherNumber={trialBalance ? `${formatDate(trialBalance.from)} TO ${formatDate(trialBalance.asOn)}` : `AS ON ${formatDate(asOnDate)}`}
        >
          {trialBalance?.groups ? (
            <table className="w-full text-xs border-collapse border border-border">
              <thead className="bg-surface-alt">
                <tr>
                  <th className="border border-border p-2 text-left w-20">Code</th>
                  <th className="border border-border p-2 text-left">Account Head</th>
                  <th className="border border-border p-2 text-right">Opening Balance</th>
                  <th className="border border-border p-2 text-right">Period Debit (₹)</th>
                  <th className="border border-border p-2 text-right">Period Credit (₹)</th>
                  <th className="border border-border p-2 text-right">Closing Debit (₹)</th>
                  <th className="border border-border p-2 text-right">Closing Credit (₹)</th>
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
                  if (!visibleAccounts.length) return null;
                  return [
                    <tr key={`grp-${grp.groupId}`} className="bg-surface-alt/60 font-semibold">
                      <td colSpan={7} className="border border-border p-2 text-main">
                        {grp.groupCode} · {grp.groupName} <span className="text-[11px] font-normal text-muted">({grp.nature})</span>
                      </td>
                    </tr>,
                    ...visibleAccounts.map((acc) => (
                      <tr key={acc.accountId} className="hover:bg-surface-alt/20">
                        <td className="border border-border p-2 tabular-nums-slashed text-muted">{acc.code}</td>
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
                          {Number(acc.periodDebit) > 0 ? formatINR(rupeesStringToPaise(acc.periodDebit)) : '—'}
                        </td>
                        <td className="border border-border p-2 text-right tabular-nums-slashed">
                          {Number(acc.periodCredit) > 0 ? formatINR(rupeesStringToPaise(acc.periodCredit)) : '—'}
                        </td>
                        <td className="border border-border p-2 text-right tabular-nums-slashed font-medium">
                          {Number(acc.closingDebit) > 0 ? formatINR(rupeesStringToPaise(acc.closingDebit)) : '—'}
                        </td>
                        <td className="border border-border p-2 text-right tabular-nums-slashed font-medium">
                          {Number(acc.closingCredit) > 0 ? formatINR(rupeesStringToPaise(acc.closingCredit)) : '—'}
                        </td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
              <tfoot className="bg-surface-alt font-bold text-xs sm:text-sm">
                <tr>
                  <td colSpan={3} className="border border-border p-2.5 text-right">
                    Grand Total {trialBalance.isBalanced ? '(Matched)' : `(Diff: ₹${trialBalance.difference})`}
                  </td>
                  <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(rupeesStringToPaise(trialBalance.totals?.periodDebit))}</td>
                  <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(rupeesStringToPaise(trialBalance.totals?.periodCredit))}</td>
                  <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(rupeesStringToPaise(trialBalance.totals?.closingDebit))}</td>
                  <td className="border border-border p-2.5 text-right tabular-nums-slashed">{formatINR(rupeesStringToPaise(trialBalance.totals?.closingCredit))}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="text-xs text-muted p-4">{loading ? 'Loading Trial Balance...' : 'No Trial Balance data.'}</p>
          )}
        </PrintLayout>
      )}

      {/* TAB 2: PROFIT & LOSS */}
      {tab === 'pnl' && pnlPrimary && (
        <PrintLayout
          documentTitle="Trading & Profit & Loss Account"
          voucherNumber={`${formatDate(pnlPrimary.period?.from || fromDate)} TO ${formatDate(pnlPrimary.period?.to || toDate)}`}
        >
          {(pnlPrimary.warnings || []).map((w, idx) => (
            <div key={idx} className="mb-3 rounded border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning flex items-center gap-2">
              <LuTriangleAlert className="h-4 w-4 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card title="Cost of Goods Sold & Direct Expenses">
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between"><dt className="text-muted">Opening Stock</dt><dd className="tabular-nums-slashed font-medium">{formatINR(rupeesStringToPaise(pnlPrimary.tradingAccount?.costOfGoodsSold?.openingStock))}</dd></div>
                {(pnlPrimary.tradingAccount?.costOfGoodsSold?.purchaseLines || []).map((l) => (
                  <div key={l.accountId} className="flex justify-between">
                    <dt><button type="button" onClick={() => openDrilldown(l)} className="hover:text-accent hover:underline cursor-pointer">{l.code} · {l.name}</button></dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.amount))}</dd>
                  </div>
                ))}
                {(pnlPrimary.tradingAccount?.costOfGoodsSold?.directExpenseLines || []).map((l) => (
                  <div key={l.accountId} className="flex justify-between">
                    <dt><button type="button" onClick={() => openDrilldown(l)} className="hover:text-accent hover:underline cursor-pointer">{l.code} · {l.name}</button></dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.amount))}</dd>
                  </div>
                ))}
                <div className="flex justify-between text-success">
                  <dt>Less: Closing Stock ({pnlPrimary.tradingAccount?.costOfGoodsSold?.closingStockSource})</dt>
                  <dd className="tabular-nums-slashed">-{formatINR(rupeesStringToPaise(pnlPrimary.tradingAccount?.costOfGoodsSold?.lessClosingStock))}</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 font-bold">
                  <dt>Total COGS</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(pnlPrimary.tradingAccount?.costOfGoodsSold?.totalCogs))}</dd>
                </div>
              </dl>
            </Card>

            <Card title="Sales Revenue & Gross Profit">
              <dl className="space-y-2 text-xs">
                {(pnlPrimary.tradingAccount?.sales?.lines || []).map((l) => (
                  <div key={l.accountId} className="flex justify-between">
                    <dt><button type="button" onClick={() => openDrilldown(l)} className="hover:text-accent hover:underline cursor-pointer">{l.code} · {l.name}</button></dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.amount))}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-2 font-bold">
                  <dt>Net Sales</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(pnlPrimary.tradingAccount?.sales?.netSales))}</dd>
                </div>
                <div className="flex justify-between text-sm font-bold pt-2 text-accent">
                  <dt>Gross Profit</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(pnlPrimary.tradingAccount?.grossProfit))}</dd>
                </div>
              </dl>
            </Card>

            <Card title="Indirect / Operating Expenses">
              <dl className="space-y-1.5 text-xs">
                {(pnlPrimary.profitAndLossAccount?.indirectExpenses?.lines || []).map((l) => (
                  <div key={l.accountId} className="flex justify-between">
                    <dt><button type="button" onClick={() => openDrilldown(l)} className="hover:text-accent hover:underline cursor-pointer">{l.code} · {l.name}</button></dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.amount))}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-2 font-bold">
                  <dt>Total Indirect Expenses</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(pnlPrimary.profitAndLossAccount?.indirectExpenses?.total))}</dd>
                </div>
              </dl>
            </Card>

            <Card title="Other Income & Net Profit">
              <dl className="space-y-1.5 text-xs">
                {(pnlPrimary.profitAndLossAccount?.otherIncome?.lines || []).map((l) => (
                  <div key={l.accountId} className="flex justify-between">
                    <dt><button type="button" onClick={() => openDrilldown(l)} className="hover:text-accent hover:underline cursor-pointer">{l.code} · {l.name}</button></dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.amount))}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-2 font-bold">
                  <dt>Total Other Income</dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(pnlPrimary.profitAndLossAccount?.otherIncome?.total))}</dd>
                </div>
              </dl>
            </Card>
          </div>

          <div className="mt-4 rounded-lg border border-border bg-surface-alt p-4 flex items-center justify-between text-sm font-bold">
            <span>{Number(pnlPrimary.summary?.netProfit || 0) >= 0 ? 'Net Profit' : 'Net Loss'}</span>
            <span className={`tabular-nums-slashed ${Number(pnlPrimary.summary?.netProfit || 0) >= 0 ? 'text-success' : 'text-danger'}`}>
              {formatINR(rupeesStringToPaise(pnlPrimary.summary?.netProfit))}
            </span>
          </div>
        </PrintLayout>
      )}

      {/* TAB 3: BALANCE SHEET */}
      {tab === 'bs' && bsData && (
        <PrintLayout documentTitle="Balance Sheet" voucherNumber={`AS ON ${formatDate(bsData.asOnDate || asOnDate)}`}>
          {(bsData.warnings || []).map((w, idx) => (
            <div
              key={idx}
              className={`mb-3 rounded border px-3 py-2 text-xs flex items-center gap-2 ${
                w.severity === 'error'
                  ? 'border-danger/50 bg-danger-soft text-danger font-semibold'
                  : 'border-warning/40 bg-warning-soft text-warning'
              }`}
            >
              <LuTriangleAlert className="h-4 w-4 shrink-0" />
              <span>{w.message}</span>
            </div>
          ))}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card title="Liabilities & Equity">
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between"><dt className="text-muted">Trade Payables (Creditors)</dt><dd className="tabular-nums-slashed font-medium">{formatINR(rupeesStringToPaise(bsData.liabilities?.tradePayables))}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Advances from Customers</dt><dd className="tabular-nums-slashed font-medium">{formatINR(rupeesStringToPaise(bsData.liabilities?.advancesFromCustomers))}</dd></div>
                {(bsData.liabilities?.otherCurrentLiabilities?.accounts || []).map((a) => (
                  <div key={a.accountId} className="flex justify-between"><dt>{a.code} · {a.name}</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(a.balance))}</dd></div>
                ))}
                {(bsData.liabilities?.negativeCashAndBank?.accounts || []).map((a) => (
                  <div key={a.accountId} className="flex justify-between text-danger font-semibold">
                    <dt>{a.name}</dt>
                    <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(a.balance))}</dd>
                  </div>
                ))}
                <div className="flex justify-between border-t border-border pt-2 font-semibold"><dt>Total Liabilities</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.liabilities?.totalLiabilities))}</dd></div>
                <div className="pt-2 border-t border-border/60 font-semibold text-main">Equity &amp; Reserves</div>
                {(bsData.equity?.accounts || []).map((a) => (
                  <div key={a.accountId} className="flex justify-between"><dt>{a.code} · {a.name}</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(a.balance))}</dd></div>
                ))}
                <div className="flex justify-between"><dt className="text-muted">Prior Years Surplus</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.equity?.priorYearsSurplus))}</dd></div>
                <div className="flex justify-between text-accent font-medium">
                  <dt>
                    Current Period Profit / (Loss)
                    {bsData.assets?.closingStock?.source !== 'VALUATION' ? ' (Provisional)' : ''}
                  </dt>
                  <dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.equity?.currentPeriodProfit))}</dd>
                </div>
                <div className="flex justify-between border-t-2 border-border pt-2 text-sm font-bold"><dt>Total Liabilities &amp; Equity</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.totalLiabilitiesAndEquity))}</dd></div>
              </dl>
            </Card>

            <Card title="Assets">
              <dl className="space-y-2 text-xs">
                <div className="font-semibold text-main">Cash &amp; Bank Balances</div>
                {(bsData.assets?.cashAndBank?.accounts || []).map((a) => (
                  <div key={a.accountId} className="flex justify-between"><dt>{a.code} · {a.name}</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(a.balance))}</dd></div>
                ))}
                <div className="flex justify-between"><dt className="text-muted">Trade Receivables (Debtors)</dt><dd className="tabular-nums-slashed font-medium">{formatINR(rupeesStringToPaise(bsData.assets?.tradeReceivables))}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Advances to Vendors</dt><dd className="tabular-nums-slashed font-medium">{formatINR(rupeesStringToPaise(bsData.assets?.advancesToVendors))}</dd></div>
                <div className="flex justify-between text-success font-medium"><dt>Closing Stock ({bsData.assets?.closingStock?.source})</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.assets?.closingStock?.amount))}</dd></div>
                {(bsData.assets?.otherCurrentAssets?.accounts || []).map((a) => (
                  <div key={a.accountId} className="flex justify-between"><dt>{a.code} · {a.name}</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(a.balance))}</dd></div>
                ))}
                <div className="flex justify-between border-t-2 border-border pt-2 text-sm font-bold"><dt>Total Assets</dt><dd className="tabular-nums-slashed">{formatINR(rupeesStringToPaise(bsData.assets?.totalAssets))}</dd></div>
              </dl>
            </Card>
          </div>
        </PrintLayout>
      )}

      {/* TAB 4: STOCK VALUATION */}
      {tab === 'valuation' && (
        <div className="space-y-4">
          <Card
            title={`Closing Stock Valuation Suggestion — As On ${formatDate(asOnDate)}`}
            subtitle="Uses weighted average purchase cost per product; adjust rates if needed and save snapshot for P&L / Balance Sheet"
            action={
              <div className="flex gap-2">
                <Button size="xs" variant="outline" icon={LuSparkles} onClick={() => dispatch(suggestStockValuationThunk({ asOn: asOnDate }))}>
                  Recompute Weighted Avg
                </Button>
                {can('stock.valuation.manage') && (
                  <Button size="xs" icon={LuSave} loading={valSaving} disabled={!valLines.length} onClick={handleSaveValuation}>
                    Save Snapshot
                  </Button>
                )}
              </div>
            }
          >
            <div className="mb-3 max-w-md">
              <Input label="Valuation Notes (Optional)" value={valNotes} onChange={(e) => setValNotes(e.target.value)} placeholder="e.g. Q3 Closing Stock Audit" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border p-2 text-left">Code</th>
                    <th className="border border-border p-2 text-left">Product / Variety</th>
                    <th className="border border-border p-2 text-right">Stock Qty (KG)</th>
                    <th className="border border-border p-2 text-right">Rate / KG (₹)</th>
                    <th className="border border-border p-2 text-right">Total Value (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {valLines.map((l) => (
                    <tr key={l.productId}>
                      <td className="border border-border p-2 tabular-nums-slashed text-muted">{l.productCode}</td>
                      <td className="border border-border p-2 font-medium">{l.productName}</td>
                      <td className="border border-border p-2 text-right tabular-nums-slashed">{Number(l.quantityKg).toFixed(3)}</td>
                      <td className="border border-border p-1.5 text-right w-36">
                        <input
                          type="number"
                          step="0.01"
                          value={l.ratePerKg}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRateOverrides((prev) => ({ ...prev, [l.productId]: val }));
                          }}
                          className="w-full rounded border border-border bg-surface px-2 py-1 text-right text-xs tabular-nums-slashed"
                        />
                      </td>
                      <td className="border border-border p-2 text-right tabular-nums-slashed font-semibold">
                        {formatINR(Math.round(Number(l.quantityKg || 0) * Number(l.ratePerKg || 0) * 100))}
                      </td>
                    </tr>
                  ))}
                  {valLines.length === 0 && (
                    <tr><td colSpan={5} className="p-4 text-center text-muted">No non-zero stock balances as on selected date.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Saved Closing Stock Valuation Snapshots">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border p-2 text-left">As On Date</th>
                    <th className="border border-border p-2 text-left">Method</th>
                    <th className="border border-border p-2 text-right">Items</th>
                    <th className="border border-border p-2 text-right">Total Value</th>
                    <th className="border border-border p-2 text-left">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {stockValuations.map((v) => (
                    <tr
                      key={v.id}
                      onClick={() => accountingService.getStockValuationById(v.id).then(setValDetail).catch(() => {})}
                      className="hover:bg-surface-alt/40 cursor-pointer"
                    >
                      <td className="border border-border p-2">{formatDate(v.asOnDate)}</td>
                      <td className="border border-border p-2">{v.method}</td>
                      <td className="border border-border p-2 text-right">{v.lineCount ?? v.lines?.length ?? '—'}</td>
                      <td className="border border-border p-2 text-right font-bold tabular-nums-slashed">{formatINR(rupeesStringToPaise(v.totalValue))}</td>
                      <td className="border border-border p-2 text-muted">{v.notes || '—'}</td>
                    </tr>
                  ))}
                  {stockValuations.length === 0 && (
                    <tr><td colSpan={5} className="p-4 text-center text-muted">No saved stock valuations yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Modal
            open={Boolean(valDetail)}
            onClose={() => setValDetail(null)}
            title={`Stock Valuation Snapshot — ${formatDate(valDetail?.asOnDate)}`}
            size="lg"
          >
            {valDetail && (
              <div className="space-y-3 text-xs">
                <p><strong>Method:</strong> {valDetail.method} • <strong>Total Value:</strong> {formatINR(rupeesStringToPaise(valDetail.totalValue))}</p>
                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full text-xs">
                    <thead className="bg-surface-alt border-b border-border">
                      <tr>
                        <th className="p-2 text-left">Product</th>
                        <th className="p-2 text-right">Qty (KG)</th>
                        <th className="p-2 text-right">Rate / KG</th>
                        <th className="p-2 text-right">Total Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {(valDetail.lines || []).map((l) => (
                        <tr key={l.id}>
                          <td className="p-2 font-medium">{l.product?.name || l.productId}</td>
                          <td className="p-2 text-right tabular-nums-slashed">{l.quantityKg}</td>
                          <td className="p-2 text-right tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.ratePerKg))}</td>
                          <td className="p-2 text-right font-bold tabular-nums-slashed">{formatINR(rupeesStringToPaise(l.totalValue))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {/* TAB 5: GST REGISTERS & SUMMARY */}
      {tab === 'gst' && (
        <div className="space-y-4">
          <Tabs
            activeTab={gstSubTab}
            onChange={setGstSubTab}
            tabs={[
              { key: 'summary', label: 'Monthly GST Liability Summary' },
              { key: 'sales', label: 'GST Sales Register' },
              { key: 'purchases', label: 'GST Purchase Register' },
              { key: 'hsn', label: 'HSN Summary' },
            ]}
          />

          {gstSubTab === 'summary' && gstSummary && (
            <Card title="Monthly GST Summary (Output Tax vs Input ITC)">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded border border-border p-3">
                  <p className="font-bold text-main mb-1">Output GST (Sales &amp; Returns)</p>
                  <p>CGST: {formatINR(rupeesStringToPaise(gstSummary.output?.cgst))}</p>
                  <p>SGST: {formatINR(rupeesStringToPaise(gstSummary.output?.sgst))}</p>
                  <p>IGST: {formatINR(rupeesStringToPaise(gstSummary.output?.igst))}</p>
                  <p className="font-bold mt-1">Total Output: {formatINR(rupeesStringToPaise(gstSummary.output?.total))}</p>
                </div>
                <div className="rounded border border-border p-3">
                  <p className="font-bold text-main mb-1">Input Tax Credit (Purchases &amp; Expenses)</p>
                  <p>CGST: {formatINR(rupeesStringToPaise(gstSummary.input?.cgst))}</p>
                  <p>SGST: {formatINR(rupeesStringToPaise(gstSummary.input?.sgst))}</p>
                  <p>IGST: {formatINR(rupeesStringToPaise(gstSummary.input?.igst))}</p>
                  <p className="font-bold mt-1">Total ITC: {formatINR(rupeesStringToPaise(gstSummary.input?.total))}</p>
                </div>
                <div className="rounded border border-border p-3 bg-surface-alt/50">
                  <p className="font-bold text-main mb-1">Net GST Payable / (Credit)</p>
                  <p>CGST: {formatINR(rupeesStringToPaise(gstSummary.netPayable?.cgst))}</p>
                  <p>SGST: {formatINR(rupeesStringToPaise(gstSummary.netPayable?.sgst))}</p>
                  <p>IGST: {formatINR(rupeesStringToPaise(gstSummary.netPayable?.igst))}</p>
                  <p className="font-bold text-accent mt-1">Total Net Payable: {formatINR(rupeesStringToPaise(gstSummary.netPayable?.total))}</p>
                </div>
              </div>
            </Card>
          )}

          {gstSubTab === 'sales' && gstSales && (
            <Card title="GST Sales Register">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-border">
                  <thead className="bg-surface-alt">
                    <tr>
                      <th className="border border-border p-2 text-left">Doc #</th>
                      <th className="border border-border p-2 text-left">Date</th>
                      <th className="border border-border p-2 text-left">Party / GSTIN</th>
                      <th className="border border-border p-2 text-right">Taxable</th>
                      <th className="border border-border p-2 text-right">CGST</th>
                      <th className="border border-border p-2 text-right">SGST</th>
                      <th className="border border-border p-2 text-right">IGST</th>
                      <th className="border border-border p-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(gstSales.items || []).map((row, i) => (
                      <tr key={row.id || i}>
                        <td className="border border-border p-2 font-bold">{row.documentNumber}</td>
                        <td className="border border-border p-2">{formatDate(row.documentDate)}</td>
                        <td className="border border-border p-2">{row.partyName} {row.partyGstin ? `(${row.partyGstin})` : ''}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.taxableAmount))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.cgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.sgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.igst))}</td>
                        <td className="border border-border p-2 text-right font-bold">{formatINR(rupeesStringToPaise(row.totalAmount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {gstSubTab === 'purchases' && gstPurchases && (
            <Card title="GST Purchase Register">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-border">
                  <thead className="bg-surface-alt">
                    <tr>
                      <th className="border border-border p-2 text-left">Doc #</th>
                      <th className="border border-border p-2 text-left">Date</th>
                      <th className="border border-border p-2 text-left">Vendor / GSTIN</th>
                      <th className="border border-border p-2 text-right">Taxable</th>
                      <th className="border border-border p-2 text-right">CGST</th>
                      <th className="border border-border p-2 text-right">SGST</th>
                      <th className="border border-border p-2 text-right">IGST</th>
                      <th className="border border-border p-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(gstPurchases.items || []).map((row, i) => (
                      <tr key={row.id || i}>
                        <td className="border border-border p-2 font-bold">{row.documentNumber}</td>
                        <td className="border border-border p-2">{formatDate(row.documentDate)}</td>
                        <td className="border border-border p-2">{row.partyName} {row.partyGstin ? `(${row.partyGstin})` : ''}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.taxableAmount))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.cgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.sgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.igst))}</td>
                        <td className="border border-border p-2 text-right font-bold">{formatINR(rupeesStringToPaise(row.totalAmount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {gstSubTab === 'hsn' && gstHsn && (
            <Card title="HSN-wise GST Summary">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-border">
                  <thead className="bg-surface-alt">
                    <tr>
                      <th className="border border-border p-2 text-left">HSN Code</th>
                      <th className="border border-border p-2 text-right">GST Rate %</th>
                      <th className="border border-border p-2 text-right">Total Qty (KG)</th>
                      <th className="border border-border p-2 text-right">Taxable Value</th>
                      <th className="border border-border p-2 text-right">CGST</th>
                      <th className="border border-border p-2 text-right">SGST</th>
                      <th className="border border-border p-2 text-right">IGST</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(gstHsn.items || []).map((row, idx) => (
                      <tr key={`${row.hsnCode}-${idx}`}>
                        <td className="border border-border p-2 font-bold tabular-nums-slashed">{row.hsnCode || 'UNSPECIFIED'}</td>
                        <td className="border border-border p-2 text-right">{row.gstRate}%</td>
                        <td className="border border-border p-2 text-right tabular-nums-slashed">{row.quantityKg}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.taxableAmount))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.cgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.sgst))}</td>
                        <td className="border border-border p-2 text-right">{formatINR(rupeesStringToPaise(row.igst))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* P&L Line Drill-down Modal */}
      <Modal
        open={Boolean(drillAccount)}
        onClose={() => setDrillAccount(null)}
        title={`Account Drill-Down: ${drillAccount?.code || ''} · ${drillAccount?.name || ''}`}
        size="lg"
      >
        <div className="overflow-x-auto text-xs">
          <table className="w-full border-collapse border border-border">
            <thead className="bg-surface-alt">
              <tr>
                <th className="border border-border p-2 text-left">Date</th>
                <th className="border border-border p-2 text-left">Entry #</th>
                <th className="border border-border p-2 text-left">Narration</th>
                <th className="border border-border p-2 text-right">Debit</th>
                <th className="border border-border p-2 text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {(pnlDrilldown?.items || []).map((row, idx) => (
                <tr key={row.id || idx}>
                  <td className="border border-border p-2">{formatDate(row.entryDate)}</td>
                  <td className="border border-border p-2 font-bold">{row.entryNumber}</td>
                  <td className="border border-border p-2">{row.narration}</td>
                  <td className="border border-border p-2 text-right">{Number(row.debit) > 0 ? formatINR(rupeesStringToPaise(row.debit)) : '—'}</td>
                  <td className="border border-border p-2 text-right">{Number(row.credit) > 0 ? formatINR(rupeesStringToPaise(row.credit)) : '—'}</td>
                </tr>
              ))}
              {(!pnlDrilldown?.items || pnlDrilldown.items.length === 0) && (
                <tr><td colSpan={5} className="p-4 text-center text-muted">No entries in this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Modal>
    </div>
  );
}