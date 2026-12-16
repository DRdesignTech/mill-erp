import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuRefreshCw } from 'react-icons/lu';
import { pushToast } from '@/store/actions';
import { selectLedgerPostings } from '@/store/selectors/erpSelectors';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import DataTable from '@/components/shared/DataTable';
import DateRangePicker from '@/components/shared/DateRangePicker';
import Button from '@/components/ui/Button';

export default function BooksPage() {
  const dispatch = useDispatch();
  const postings = useSelector(selectLedgerPostings);
  const accounts = useSelector((state) => state.accounting.accounts);

  const [tab, setTab] = useState('day');
  const [bankId, setBankId] = useState(ACCOUNT_IDS.BANK_HDFC);
  const [stmtAccId, setStmtAccId] = useState(ACCOUNT_IDS.RECEIVABLE);
  const [fromDate, setFromDate] = useState('2026-06-01');
  const [toDate, setToDate] = useState('2026-12-04');
  const { filters, setFilter, setSort } = useTableFilters({ pageSize: 12 });

  const bankAccounts = useMemo(() => accounts.filter((a) => a.subGroup === 'Cash & Bank' && a.id !== ACCOUNT_IDS.CASH), [accounts]);

  const rows = useMemo(() => {
    return postings.filter((p) => {
      if (fromDate && p.date < fromDate) return false;
      if (toDate && p.date > toDate) return false;
      if (tab === 'cash') return p.accountId === ACCOUNT_IDS.CASH;
      if (tab === 'bank') return p.accountId === bankId;
      if (tab === 'statement') return p.accountId === stmtAccId;
      return true; // Day book
    });
  }, [postings, tab, bankId, stmtAccId, fromDate, toDate]);

  const bookCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    bookCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    bookCol({ key: 'voucherNumber', label: 'Voucher #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span> }),
    bookCol({ key: 'voucherType', label: 'Voucher Type', render: (r) => renderTruncated(r.voucherType, 'max-w-[85px] xl:max-w-[130px]') }),
    bookCol({ key: 'accountName', label: 'Account', render: (r) => renderTruncated(r.accountName, 'max-w-[110px] xl:max-w-[185px] 2xl:max-w-[240px]') }),
    bookCol({ key: 'narration', label: 'Narration', render: (r) => renderTruncated(r.narration, 'max-w-[125px] xl:max-w-[220px] 2xl:max-w-[300px]') }),
    bookCol({ key: 'debitPaise', label: 'Debit (₹)', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => (r.debitPaise ? formatINR(r.debitPaise) : '—'), footer: (l) => formatINR(l.reduce((s, r) => s + r.debitPaise, 0)) }),
    bookCol({ key: 'creditPaise', label: 'Credit (₹)', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => (r.creditPaise ? formatINR(r.creditPaise) : '—'), footer: (l) => formatINR(l.reduce((s, r) => s + r.creditPaise, 0)) }),
  ];

  return (
    <div>
      <PageHeader
        title="Day Book, Cash Book, Bank Book & Account Statements"
        subtitle="Chronological accounting books filtered by date range and account"
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={LuRefreshCw}
            onClick={() => {
              resetFilters();
              dispatch(pushToast({ type: 'info', message: 'Books & statements refreshed.' }));
            }}
          >
            Refresh
          </Button>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setFilter('page', 1);
        }}
        className="mb-4"
        tabs={[
          { key: 'day', label: 'Day Book' },
          { key: 'cash', label: 'Cash Book' },
          { key: 'bank', label: 'Bank Book' },
          { key: 'statement', label: 'Account Statements' },
        ]}
      />

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <DateRangePicker
          label="Period"
          fromDate={fromDate}
          toDate={toDate}
          onFromChange={(d) => { setFromDate(d); setFilter('page', 1); }}
          onToChange={(d) => { setToDate(d); setFilter('page', 1); }}
        />
        {tab === 'bank' && (
          <Select label="Bank Account" value={bankId} onChange={(e) => { setBankId(e.target.value); setFilter('page', 1); }} options={bankAccounts.map((b) => ({ value: b.id, label: b.name }))} />
        )}
        {tab === 'statement' && (
          <Select label="Account" value={stmtAccId} onChange={(e) => { setStmtAccId(e.target.value); setFilter('page', 1); }} options={accounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))} />
        )}
      </div>

      <DataTable
        columns={columns}
        data={rows}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="entries"
        scrollClassName="overflow-x-auto"
        showTotals
        exportFileName={`mill-erp-${tab}-book`}
      />
    </div>
  );
}
