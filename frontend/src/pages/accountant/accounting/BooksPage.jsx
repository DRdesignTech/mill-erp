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
import {
  plainAccountName,
  plainGroupName,
  plainVoucherType,
  plainSideLabel,
} from '@/utils/plainAccounting';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import PageHeader from '@/components/shared/PageHeader';
import FullAccountsPackButton from '@/components/shared/FullAccountsPackButton';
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
      typeLabel: plainVoucherType(e.voucherType),
      accountsSummary: (e.lines || [])
        .map((l) => {
          const label = plainAccountName(l.accountCode, l.accountName);
          return `${label}${Number(l.debit) > 0 ? ` (+₹${l.debit})` : ` (−₹${l.credit})`}`;
        })
        .join(' · '),
      amountPaise: rupeesStringToPaise(e.totalAmount),
    }));
  }, [dayBook]);

  const singleBookReport = tab === 'cash' ? cashBook : tab === 'bank' ? bankBook : accountStatement;
  const singleBookRows = useMemo(
    () =>
      (singleBookReport?.lines || singleBookReport?.items || []).map((r) => ({
        ...r,
        id: r.lineId || r.id,
        typeLabel: plainVoucherType(r.voucherType),
        counterpartyLabel: Array.isArray(r.counterAccounts)
          ? r.counterAccounts
              .map((c) => c.partyName || plainAccountName(c.accountCode, c.accountName || c.name || ''))
              .filter(Boolean)
              .join(', ') || r.partyName || '—'
          : r.counterAccounts || r.partyName || '—',
      })),
    [singleBookReport]
  );

  const glGroups = useMemo(() => {
    if (Array.isArray(generalLedger?.groups) && generalLedger.groups.length > 0) {
      return generalLedger.groups;
    }
    const accounts = Array.isArray(generalLedger?.accounts) ? generalLedger.accounts : [];
    const map = new Map();
    for (const acc of accounts) {
      const grp = acc.group || { id: 'other', code: 'OTHER', name: 'Other Accounts', nature: '' };
      if (!map.has(grp.id)) {
        map.set(grp.id, {
          groupId: grp.id,
          groupCode: grp.code,
          groupName: plainGroupName(grp.code, grp.name),
          nature: grp.nature,
          accounts: [],
        });
      }
      map.get(grp.id).accounts.push(acc);
    }
    return Array.from(map.values());
  }, [generalLedger]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Daily, Cash & Bank Books"
        subtitle="Simple view of money coming in, money going out, and every account balance"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadBook}>
              Refresh
            </Button>
            <FullAccountsPackButton size="sm" />
          </div>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setPage(1);
        }}
        tabs={[
          { key: 'day', label: 'Daily Entries' },
          { key: 'cash', label: 'Cash Book (Office Cash)' },
          { key: 'bank', label: 'Bank Book' },
          { key: 'gl', label: 'All Account Balances' },
          { key: 'statement', label: 'Single Account History' },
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
              label="Account"
              value={effectiveAccId}
              onChange={(e) => { setStmtAccId(e.target.value); setPage(1); }}
              options={ledgerAccounts.map((a) => ({ value: a.id, label: `${plainAccountName(a.code, a.name)} (${a.code})` }))}
            />
          )}
          {tab === 'day' && (
            <Select
              label="Entry Type"
              value={voucherTypeFilter}
              onChange={(e) => { setVoucherTypeFilter(e.target.value); setPage(1); }}
              options={[
                { value: '', label: 'All Types' },
                { value: 'PURCHASE', label: 'Purchase Bill' },
                { value: 'PURCHASE_RETURN', label: 'Purchase Return' },
                { value: 'SALES_INVOICE', label: 'Sales Bill' },
                { value: 'SALES_RETURN', label: 'Sales Return' },
                { value: 'RECEIPT', label: 'Customer Payment In' },
                { value: 'PAYMENT', label: 'Vendor Payment Out' },
                { value: 'EXPENSE', label: 'Expense Bill' },
                { value: 'CREDIT_NOTE', label: 'Credit Note' },
                { value: 'DEBIT_NOTE', label: 'Debit Note' },
                { value: 'MANUAL_JOURNAL', label: 'Manual Adjustment' },
                { value: 'CONTRA', label: 'Cash ↔ Bank Transfer' },
                { value: 'CLOSING', label: 'Year-End Closing' },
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
            bookCol({ key: 'voucherType', label: 'What', render: (r) => <Badge tone="neutral">{r.typeLabel}</Badge> }),
            bookCol({ key: 'sourceNumber', label: 'Bill #', render: (r) => r.sourceNumber || '—' }),
            bookCol({ key: 'narration', label: 'Details', render: (r) => renderTruncated(r.narration, 'max-w-[160px] xl:max-w-[260px]') }),
            bookCol({ key: 'accountsSummary', label: 'Accounts Affected', render: (r) => renderTruncated(r.accountsSummary, 'max-w-[200px] xl:max-w-[340px]') }),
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
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div>
                  <p className="text-muted">Account</p>
                  <p className="font-bold text-main">
                    {singleBookReport.account ? plainAccountName(singleBookReport.account.code, singleBookReport.account.name) : 'Cash / Bank'}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Starting Balance</p>
                  <p className="font-bold tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.openingBalance?.amount))}{' '}
                    <span className="text-[10px] font-medium text-muted">
                      ({plainSideLabel(singleBookReport.openingBalance?.side, tab === 'cash' || tab === 'bank' ? 'cash_bank' : 'general')})
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-muted">
                    {tab === 'cash' || tab === 'bank' ? 'Money Received (In)' : 'Added / Debit'}
                  </p>
                  <p className="font-bold text-success tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.periodTotals?.debit))}
                  </p>
                </div>
                <div>
                  <p className="text-muted">
                    {tab === 'cash' || tab === 'bank' ? 'Money Paid Out' : 'Reduced / Credit'}
                  </p>
                  <p className="font-bold text-warning tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.periodTotals?.credit))}
                  </p>
                </div>
                <div>
                  <p className="text-muted">Remaining Balance</p>
                  <p className="font-bold text-accent tabular-nums-slashed">
                    {formatINR(rupeesStringToPaise(singleBookReport.closingBalance?.amount))}{' '}
                    <span className="text-[10px] font-medium text-muted">
                      ({plainSideLabel(singleBookReport.closingBalance?.side, tab === 'cash' || tab === 'bank' ? 'cash_bank' : 'general')})
                    </span>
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
              bookCol({ key: 'voucherType', label: 'What', render: (r) => r.typeLabel }),
              bookCol({ key: 'counterparty', label: 'Party / Account', render: (r) => renderTruncated(r.counterpartyLabel || '—', 'max-w-[160px] xl:max-w-[240px]') }),
              bookCol({ key: 'narration', label: 'Details', render: (r) => renderTruncated(r.narration, 'max-w-[160px] xl:max-w-[260px]') }),
              bookCol({
                key: 'debit',
                label: tab === 'cash' || tab === 'bank' ? 'Money In' : 'Added (Dr)',
                align: 'right',
                cellClassName: 'tabular-nums-slashed text-success font-medium',
                render: (r) => (Number(r.debit) > 0 ? formatINR(rupeesStringToPaise(r.debit)) : '—'),
                footer: (list) => formatINR(list.reduce((s, r) => s + (Number(r.debit) > 0 ? rupeesStringToPaise(r.debit) : 0), 0)),
              }),
              bookCol({
                key: 'credit',
                label: tab === 'cash' || tab === 'bank' ? 'Money Out' : 'Reduced (Cr)',
                align: 'right',
                cellClassName: 'tabular-nums-slashed text-warning font-medium',
                render: (r) => (Number(r.credit) > 0 ? formatINR(rupeesStringToPaise(r.credit)) : '—'),
                footer: (list) => formatINR(list.reduce((s, r) => s + (Number(r.credit) > 0 ? rupeesStringToPaise(r.credit) : 0), 0)),
              }),
              bookCol({
                key: 'runningBalance',
                label: 'Balance Left',
                align: 'right',
                cellClassName: 'tabular-nums-slashed font-semibold',
                render: (r) =>
                  r.runningBalance
                    ? `${formatINR(rupeesStringToPaise(r.runningBalance.amount))} (${plainSideLabel(r.runningBalance.side, tab === 'cash' || tab === 'bank' ? 'cash_bank' : 'general')})`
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
            showTotals
            exportFileName={`mill-erp-${tab}-book`}
          />
        </>
      )}

      {tab === 'gl' && (
        <Card title="All Account Balances" subtitle="Click any account name to see its full history">
          {glGroups.length === 0 ? (
            <p className="text-xs text-muted">{loading ? 'Loading accounts...' : 'No active balances found for this period.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-border">
                <thead className="bg-surface-alt">
                  <tr>
                    <th className="border border-border p-2 text-left w-20">Code</th>
                    <th className="border border-border p-2 text-left">Account Name</th>
                    <th className="border border-border p-2 text-right">Starting Balance</th>
                    <th className="border border-border p-2 text-right">Money In / Added</th>
                    <th className="border border-border p-2 text-right">Money Out / Reduced</th>
                    <th className="border border-border p-2 text-right">Remaining Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {glGroups.map((grp) => [
                    <tr key={`gl-g-${grp.groupId}`} className="bg-surface-alt/60 font-semibold">
                      <td colSpan={6} className="border border-border p-2">
                        {grp.groupName}
                      </td>
                    </tr>,
                    ...(grp.accounts || []).map((acc) => (
                      <tr key={acc.accountId} className="hover:bg-surface-alt/20">
                        <td className="border border-border p-2 tabular-nums-slashed text-muted">{acc.code}</td>
                        <td className="border border-border p-2 font-medium">
                          <button
                            type="button"
                            className="hover:text-accent hover:underline cursor-pointer text-left"
                            onClick={() => {
                              setStmtAccId(acc.accountId);
                              setTab('statement');
                              setPage(1);
                            }}
                          >
                            {plainAccountName(acc.code, acc.name)}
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