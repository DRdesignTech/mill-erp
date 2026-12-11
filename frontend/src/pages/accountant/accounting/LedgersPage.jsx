import { useState, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { selectLedgerPostings } from '@/store/selectors/erpSelectors';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import DataTable from '@/components/shared/DataTable';

export default function LedgersPage() {
  const postings = useSelector(selectLedgerPostings);
  const accounts = useSelector((state) => state.accounting.accounts);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);

  const [tab, setTab] = useState('vendor');
  const [vendorId, setVendorId] = useState(vendors[0]?.id || '');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [accountId, setAccountId] = useState(ACCOUNT_IDS.PURCHASE);
  const { filters, setFilter, setSort } = useTableFilters({ pageSize: 12 });

  const filtered = useMemo(() => {
    if (tab === 'vendor') return postings.filter((p) => p.partyType === 'vendor' && p.partyId === vendorId && p.accountId === ACCOUNT_IDS.PAYABLE);
    if (tab === 'customer') return postings.filter((p) => p.partyType === 'customer' && p.partyId === customerId && p.accountId === ACCOUNT_IDS.RECEIVABLE);
    if (tab === 'purchase') return postings.filter((p) => p.accountId === ACCOUNT_IDS.PURCHASE || p.accountId === ACCOUNT_IDS.PURCHASE_RETURN);
    if (tab === 'sales') return postings.filter((p) => p.accountId === ACCOUNT_IDS.SALES || p.accountId === ACCOUNT_IDS.SALES_RETURN);
    if (tab === 'expense') return postings.filter((p) => p.accountId.startsWith('acc-exp-') || p.accountId === ACCOUNT_IDS.FREIGHT_MANDI);
    return postings.filter((p) => p.accountId === accountId);
  }, [postings, tab, vendorId, customerId, accountId]);

  const ledgerCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    ledgerCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    ledgerCol({ key: 'voucherNumber', label: 'Voucher #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span> }),
    ledgerCol({ key: 'voucherType', label: 'Type', render: (r) => renderTruncated(r.voucherType, 'max-w-[85px] xl:max-w-[130px]') }),
    ledgerCol({ key: 'accountName', label: 'Account', render: (r) => renderTruncated(r.accountName, 'max-w-[110px] xl:max-w-[185px] 2xl:max-w-[240px]') }),
    ledgerCol({ key: 'narration', label: 'Particulars', render: (r) => renderTruncated(r.narration, 'max-w-[125px] xl:max-w-[220px] 2xl:max-w-[300px]') }),
    ledgerCol({ key: 'debitPaise', label: 'Debit (₹)', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => (r.debitPaise ? formatINR(r.debitPaise) : '—'), footer: (l) => formatINR(l.reduce((s, r) => s + r.debitPaise, 0)) }),
    ledgerCol({ key: 'creditPaise', label: 'Credit (₹)', align: 'right', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => (r.creditPaise ? formatINR(r.creditPaise) : '—'), footer: (l) => formatINR(l.reduce((s, r) => s + r.creditPaise, 0)) }),
  ];

  return (
    <div>
      <PageHeader title="Accounting Ledgers" subtitle="Vendor, Customer, Purchase, Sales, Expense, and General Ledgers computed live" />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setFilter('page', 1);
        }}
        className="mb-4"
        tabs={[
          { key: 'vendor', label: 'Vendor Ledger' },
          { key: 'customer', label: 'Customer Ledger' },
          { key: 'purchase', label: 'Purchase Ledger' },
          { key: 'sales', label: 'Sales Ledger' },
          { key: 'expense', label: 'Expense Ledger' },
          { key: 'general', label: 'General Ledger' },
        ]}
      />

      <div className="mb-4 max-w-sm">
        {tab === 'vendor' && (
          <Select label="Select Vendor" value={vendorId} onChange={(e) => { setVendorId(e.target.value); setFilter('page', 1); }} options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
        )}
        {tab === 'customer' && (
          <Select label="Select Customer" value={customerId} onChange={(e) => { setCustomerId(e.target.value); setFilter('page', 1); }} options={customers.map((c) => ({ value: c.id, label: c.name }))} />
        )}
        {tab === 'general' && (
          <Select label="Select Account Head" value={accountId} onChange={(e) => { setAccountId(e.target.value); setFilter('page', 1); }} options={accounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` }))} />
        )}
      </div>

      <DataTable
        columns={columns}
        data={filtered}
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
        exportFileName={`mill-erp-${tab}-ledger`}
      />
    </div>
  );
}
