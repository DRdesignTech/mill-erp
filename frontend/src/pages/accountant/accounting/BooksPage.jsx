import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuRefreshCw } from 'react-icons/lu';
import {
  fetchAccountsThunk,
  fetchDayBookThunk,
  fetchCashBookThunk,
  fetchBankBookThunk,
  fetchGeneralLedgerThunk,
  fetchAccountStatementThunk,
} from '@/store/slices/accountingSlice';
import { masterService } from '@/services/masterService';
import { rupeesStringToPaise } from '@/services/accountingService';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import DataTable from '@/components/shared/DataTable';
import DateRangePicker from '@/components/shared/DateRangePicker';

function getDefaultFyStart() {
  const now = new Date();
  const y = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-04-01`;
}

function todayCalendarIso() {
  return new Date().toISOString().slice(0, 10) || TODAY_ISO;
}

export default function BooksPage() {
  const dispatch = useDispatch();

  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) || [];
  const dayBook = useSelector((state) => state.accounting.dayBook);
  const cashBook = useSelector((state) => state.accounting.cashBook);
  const bankBook = useSelector((state) => state.accounting.bankBook);
  const generalLedger = useSelector((state) => state.accounting.generalLedger);
  const accountStatement = useSelector((state) => state.accounting.accountStatement);
  const loading = useSelector((state) => state.accounting.reportsLoading);

  const [tab, setTab] = useState('day'); // 'day' | 'cash' | 'bank' | 'gl' | 'statement'
  const [companyBanks, setCompanyBanks] = useState([]);
  const [bankId, setBankId] = useState('');
  const [stmtAccId, setStmtAccId] = useState('');
  const [voucherTypeFilter, setVoucherTypeFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [hideZero, setHideZero] = useState(true);
  const [includeClosing, setIncludeClosing] = useState(false);
  const [fromDate, setFromDate] = useState(getDefaultFyStart);
  const [toDate, setToDate] = useState(todayCalendarIso);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    dispatch(fetchAccountsThunk({ pageSize: 100 }));
    masterService
      .listCompanyBankAccounts()
      .then((list) => {
        const rows = Array.isArray(list) ? list : [];
        setCompanyBanks(rows);
        if (rows.length > 0 && !bankId) {
          setBankId((rows.find((b) => b.isDefault) || rows[0]).id);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const effectiveAccId = stmtAccId || ledgerAccounts[0]?.id || '';

  const loadBook = () => {
    const closingFlag = includeClosing ? 'true' : 'false';
    if (tab === 'day') {
      dispatch(
        fetchDayBookThunk({
          from: fromDate,
          to: toDate,
          voucherType: voucherTypeFilter || undefined,
          q: searchQ || undefined,
          includeClosing: closingFlag,
          page,
          pageSize,
        })
      );
    } else if (tab === 'cash') {
      dispatch(fetchCashBookThunk({ from: fromDate, to: toDate, includeClosing: closingFlag, page, pageSize }));
    } else if (tab === 'bank') {
      dispatch(
        fetchBankBookThunk({
          bankAccountId: bankId || undefined,
          from: fromDate,
          to: toDate,
          includeClosing: closingFlag,
          page,
          pageSize,
        })
      );
    } else if (tab === 'gl') {
      dispatch(
        fetchGeneralLedgerThunk({
          from: fromDate,
          to: toDate,
          hideZero: hideZero ? 'true' : 'false',
          includeClosing: closingFlag,
          q: searchQ || undefined,
        })
      );
    } else if (tab === 'statement' && effectiveAccId) {
      dispatch(
        fetchAccountStatementThunk({
          accountId: effectiveAccId,
          from: fromDate,
          to: toDate,
          includeClosing: closingFlag,
          page,
          pageSize,
        })
      );
    }
  };

  useEffect(() => {
    loadBook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, fromDate, toDate, bankId, effectiveAccId, voucherTypeFilter, hideZero, includeClosing, page, pageSize]);

  const bookCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  // Day Book entries flatten each journal entry into concise rows
  const dayBookRows = useMemo(() => {
    if (!dayBook?.items) return [];
    return dayBook.items.map((e) => ({
      ...e,
      accountsSummary: (e.lines || [])
        .map((l) => `${l.accountName}${Number(l.debit) > 0 ? ` (Dr ₹${l.debit})` : ` (Cr ₹${l.credit})`}`)
        .join(' · '),
      amountPaise: rupeesStringToPaise(e.totalAmount),
    }));
  }, [dayBook]);

  const singleBookReport = tab === 'cash' ? cashBook : tab === 'bank' ? bankBook : accountStatement;
  const singleBookRows = useMemo(() => singleBookReport?.items || [], [singleBookReport]);

  const glGroups = useMemo(() => generalLedger?.groups || [], [generalLedger]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Accounting Books, General Ledger & Statements"
        subtitle="Real-time M7 SQL-backed Day Book, Cash Book, Bank Book, General Ledger & Account Statements"
        actions={
          <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadBook}>
            Refresh
          </Button>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setPage(1);
        }}
        tabs={[
          { key: 'day', label: 'Day Book' },
          { key: 'cash', label: 'Cash Book' },
          { key: 'bank', label: 'Bank Book' },
          { key: 'gl', label: 'General Ledger' },
          { key: 'statement', label: 'Account Statements' },
        ]}
      />

      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <DateRangePicker
            label="Period"
            fromDate={fromDate}
            toDate={toDate}
            onFromChange={(d) => { setFromDate(d); setPage(1); }}
            onToChange={(d) => { setToDate(d); setPage(1); }}
          />
          {tab === 'bank' && (
            <Select
              label="Company Bank Account"
              value={bankId}
              onChange={(e) => { setBankId(e.target.value); setPage(1); }}
              options={companyBanks.map((b) => ({
                value: b.id,
                label: `${b.label || b.bankName} (..${b.accountLast4})`,
              }))}
            />
          )}
          {tab === 'statement' && (
            <Select
              label="Ledger Account"
              value={effectiveAccId}
              onChange={(e) => { setStmtAccId(e.target.value); setPage(1); }}
              options={ledgerAccounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))}
            />
          )}
          {tab === 'day' && (
            <Select
              label="Voucher Type"
              value={voucherTypeFilter}
              onChange={(e) => { setVoucherTypeFilter(e.target.value); setPage(1); }}
              options={[
                { value: '', label: 'All Voucher Types' },
                { value: 'PURCHASE', label: 'Purchase' },
                { value: 'PURCHASE_RETURN', label: 'Purchase Return' },
                { value: 'SALES_INVOICE', label: 'Sales Invoice' },
                { value: 'SALES_RETURN', label: 'Sales Return' },
                { value: 'RECEIPT', label: 'Receipt' },
                { value: 'PAYMENT', label: 'Payment' },
                { value: 'EXPENSE', label: 'Expense' },
                { value: 'CREDIT_NOTE', label: 'Credit Note' },
                { value: 'DEBIT_NOTE', label: 'Debit Note' },
                { value: 'MANUAL_JOURNAL', label: 'Manual Journal' },
                { value: 'CONTRA', label: 'Contra' },
                { value: 'CLOSING', label: 'Closing Entry' },
              ]}
            />
          )}
          {(tab === 'day' || tab === 'gl') && (
            <Input
              label="Search"
              placeholder="Voucher #, account, narration..."
              value={searchQ}
              onChange={(e) => { setSearchQ(e.target.value); setPage(1); }}
              onKeyDown={(e) => e.key === 'Enter' && loadBook()}
            />
          )}
          {tab === 'gl' && (
            <label className="flex items-center gap-2 text-xs text-muted pb-2 cursor-pointer">
              <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
              Hide Zero Balances
            </label>
          )}
          <label className="flex items-center gap-2 text-xs text-muted pb-2 cursor-pointer">
            <input type="checkbox" checked={includeClosing} onChange={(e) => setIncludeClosing(e.target.checked)} />
            Include Closing Entries
          </label>
        </div>
      </Card>

      {tab === 'day' && (
        <DataTable
          loading={loading}
          columns={[
            bookCol({ key: 'entryDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entryDate) }),
            bookCol({ key: 'entryNumber', label: 'Entry #', render: (r) => <span className="font-bold tabular-nums-slashed">{r.entryNumber}</span> }),
            bookCol({ key: 'voucherType', label: 'Type', render: (r) => <Badge status={r.voucherType} /> }),
            bookCol({ key: 'sourceNumber', label: 'Ref #', render: (r) => r.sourceNumber || '—' }),
            bookCol({ key: 'narration', label: 'Narration', render: (r) => renderTruncated(r.narration, 'max-w-[160px] xl:max-w-[260px]') }),
            bookCol({ key: 'accountsSummary', label: 'Postings', render: (r) => renderTruncated(r.accountsSummary, 'max-w-[200px] xl:max-w-[340px]') }),
            bookCol({
              key: 'amountPaise',
              label: 'Amount (₹)',
              align: 'right',
              cellClassName: 'tabular-nums-slashed font-bold',
              render: (r) => formatINR(r.amountPaise),
              footer: () => (dayBook?.totals?.debit ? formatINR(rupeesStringToPaise(dayBook.totals.debit)) : '—'),
            }),
          ]}
          data={dayBookRows}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[15, 25, 50, 100]}
          alwaysShowPagination
          itemLabel="entries"
          showTotals
          exportFileName="mill-erp-day-book"
        />
      )}

      {(tab === 'cash' || tab === 'bank' || tab === 'statement') && (
        <>
          {singleBookReport && (
            <Card>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-muted">Account</p>
                  <p className="font-bold text-main">
                    {singleBookReport.account ? `${singleBookReport.account.code} · ${singleBookReport.account.name}` : 'Cash / Bank'}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Opening Balance</p>
                  <p className="font-bold tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.openingBalance?.amount))} {singleBookReport.openingBalance?.side}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Period Dr / Cr</p>
                  <p className="font-bold tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.periodTotals?.debit))} /{' '}
                    {formatINR(rupeesStringToPaise(singleBookReport.periodTotals?.credit))}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Closing Balance</p>
                  <p className="font-bold text-accent tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.closingBalance?.amount))} {singleBookReport.closingBalance?.side}
                  </p>
                </div>
              </div>
            </Card>
          )}
          <DataTable
            loading={loading}
            columns={[
              bookCol({ key: 'entryDate', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entryDate) }),
              bookCol({ key: 'entryNumber', label: 'Entry #', render: (r) => <span className="font-bold tabular-nums-slashed">{r.entryNumber}</span> }),
              bookCol({ key: 'voucherType', label: 'Type' }),
              bookCol({ key: 'counterparty', label: 'Counter Account / Party', render: (r) => renderTruncated(r.counterAccounts || r.partyName || '—', 'max-w-[160px] xl:max-w-[240px]') }),
              bookCol({ key: 'narration', label: 'Narration', render: (r) => renderTruncated(r.narration, 'max-w-[160px] xl:max-w-[260px]') }),
              bookCol({ key: 'debit', label: 'Debit (₹)', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => (Number(r.debit) > 0 ? formatINR(rupeesStringToPaise(r.debit)) : '—') }),
              bookCol({ key: 'credit', label: 'Credit (₹)', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => (Number(r.credit) > 0 ? formatINR(rupeesStringToPaise(r.credit)) : '—') }),
              bookCol({
                key: 'runningBalance',
                label: 'Running Bal',
                align: 'right',
                cellClassName: 'tabular-nums-slashed font-semibold',
                render: (r) =>
                  r.runningBalance
                    ? `${formatINR(rupeesStringToPaise(r.runningBalance.amount))} ${r.runningBalance.side}`
                    : '—',
              }),
            ]}
            data={singleBookRows}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[15, 25, 50, 100]}
            alwaysShowPagination
            itemLabel="lines"
            exportFileName={`mill-erp-${tab}-book`}
          />
        </>
      )}

      {tab === 'gl' && (
        <Card title="General Ledger Summary">
          {glGroups.length === 0 ? (
            <p className="text-xs text-muted">{loading ? 'Loading General Ledger...' : 'No active ledger balances found for this period.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border p-2 text-left w-20">Code</th>
                    <th className="border border-border p-2 text-left">Account</th>
                    <th className="border border-border p-2 text-right">Opening</th>
                    <th className="border border-border p-2 text-right">Period Debit</th>
                    <th className="border border-border p-2 text-right">Period Credit</th>
                    <th className="border border-border p-2 text-right">Closing</th>
                  </tr>
                </thead>
                <tbody>
                  {glGroups.map((grp) => [
                    <tr key={`gl-g-${grp.groupId}`} className="bg-surface-alt/60 font-semibold">
                      <td colSpan={6} className="border border-border p-2">
                        {grp.groupCode} · {grp.groupName} ({grp.nature})
                      </td>
                    </tr>,
                    ...(grp.accounts || []).map((acc) => (
                      <tr key={acc.accountId} className="hover:bg-surface-alt/20">
                        <td className="border border-border p-2 tabular-nums-slashed text-muted">{acc.code}</td>
                        <td className="border border-border p-2 font-medium">
                          <button
                            type="button"
                            className="hover:text-accent hover:underline cursor-pointer"
                            onClick={() => {
                              setStmtAccId(acc.accountId);
                              setTab('statement');
                              setPage(1);
                            }}
                          >
                            {acc.name}
                          </button>
                        </td>
                        <td className="border border-border p-2 text-right tabular-nums-slashed">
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
                        <td className="border border-border p-2 text-right tabular-nums-slashed font-semibold">
                          {Number(acc.closingBalance?.amount || 0) > 0
                            ? `${formatINR(rupeesStringToPaise(acc.closingBalance.amount))} ${acc.closingBalance.side}`
                            : '—'}
                        </td>
                      </tr>
                    )),
                  ])}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
