import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useSearchParams } from 'react-router';
import { LuRefreshCw, LuShieldAlert, LuCircleAlert } from 'react-icons/lu';
import {
  fetchAccountsThunk,
  fetchFinancialYearsThunk,
  fetchLedgerReportThunk,
  fetchPartyStatementThunk,
} from '@/store/slices/accountingSlice';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { selectLedgerPostings } from '@/store/selectors/erpSelectors';
import {
  vendorsSelectors,
  customersSelectors,
  transportersSelectors,
} from '@/store/slices/mastersSlice';
import { rupeesStringToPaise } from '@/services/accountingService';
import { usePermission } from '@/hooks/usePermission';
import { ACCOUNT_IDS } from '@/utils/accounting';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import {
  plainAccountName,
  plainVoucherType,
  plainSideLabel,
} from '@/utils/plainAccounting';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Card from '@/components/ui/Card';
import DataTable from '@/components/shared/DataTable';

const EMPTY_LIST = [];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getDefaultFyFrom() {
  const now = new Date();
  const y = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-04-01`;
}

export default function LedgersPage() {
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const { can } = usePermission();

  const postings = useSelector(selectLedgerPostings);
  const ledgerAccounts = useSelector((state) => state.accounting.ledgerAccounts) ?? EMPTY_LIST;
  const financialYears = useSelector((state) => state.accounting.financialYears) ?? EMPTY_LIST;
  const ledgerReport = useSelector((state) => state.accounting.ledgerReport);
  const ledgerReportMeta = useSelector((state) => state.accounting.ledgerReportMeta);
  const loading = useSelector((state) => state.accounting.loading);

  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const transporters = useSelector(transportersSelectors.selectAll);

  const urlAccountId = searchParams.get('accountId') || '';
  const urlPartyId = searchParams.get('partyId') || '';
  const urlTab = searchParams.get('tab') || (urlAccountId ? 'general' : urlPartyId ? 'vendor' : 'vendor');

  const [tab, setTab] = useState(urlTab);
  const [fromDateOverride, setFromDateOverride] = useState(searchParams.get('from') || '');
  const [toDate, setToDate] = useState(TODAY_ISO);
  const [vendorId, setVendorId] = useState(urlPartyId || '');
  const [customerId, setCustomerId] = useState(urlPartyId || '');
  const [accountId, setAccountId] = useState(urlAccountId || '');
  const [purchaseAccountId, setPurchaseAccountId] = useState('ALL');
  const [salesAccountId, setSalesAccountId] = useState('ALL');
  const [expenseAccountId, setExpenseAccountId] = useState('ALL');
  const [livePage, setLivePage] = useState(1);
  const [livePageSize, setLivePageSize] = useState(25);
  const [includeClosing, setIncludeClosing] = useState(false);
  const [reportError, setReportError] = useState('');

  const { filters, setFilter, setSort } = useTableFilters({ pageSize: 12 });

  const openFy = financialYears.find((fy) => !fy.isClosed) || financialYears[0];
  const fromDate =
    fromDateOverride ||
    (openFy?.startDate ? String(openFy.startDate).slice(0, 10) : getDefaultFyFrom());

  // Bootstrap master lists
  useEffect(() => {
    dispatch(fetchAccountsThunk({ pageSize: 100 }));
    if (can('accounting.periods.view')) {
      dispatch(fetchFinancialYearsThunk());
    }
    if (can('vendors.view')) {
      dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
      dispatch(fetchPartiesThunk({ type: 'TRANSPORTER', pageSize: 100 }));
    }
    if (can('customers.view')) {
      dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uuidCreditors = useMemo(
    () =>
      [...vendors, ...transporters].filter((p) => UUID_REGEX.test(p.id)),
    [vendors, transporters]
  );

  const uuidCustomers = useMemo(
    () => customers.filter((c) => UUID_REGEX.test(c.id)),
    [customers]
  );

  const activeVendorId = vendorId || 'ALL';
  const activeCustomerId = customerId || 'ALL';
  const activeAccountId = accountId || 'ALL';

  const receivableAccount = useMemo(
    () => ledgerAccounts.find((a) => a.code === '1100'),
    [ledgerAccounts]
  );
  const payableAccount = useMemo(
    () => ledgerAccounts.find((a) => a.code === '2001'),
    [ledgerAccounts]
  );
  const purchaseAccounts = useMemo(
    () => ledgerAccounts.filter((a) => ['5001', '5002'].includes(a.code)),
    [ledgerAccounts]
  );
  const salesAccounts = useMemo(
    () => ledgerAccounts.filter((a) => ['4001', '4002'].includes(a.code)),
    [ledgerAccounts]
  );
  const expenseAccounts = useMemo(
    () =>
      ledgerAccounts.filter(
        (a) =>
          (a.group?.nature === 'EXPENSE' || ['DIR_EXP', 'IND_EXP'].includes(a.group?.code) || String(a.code || '').startsWith('5') || String(a.code || '').startsWith('6')) &&
          !['5001', '5002'].includes(a.code)
      ),
    [ledgerAccounts]
  );

  const isLiveTab =
    (tab === 'vendor' && ((activeVendorId === 'ALL' && Boolean(payableAccount?.id)) || UUID_REGEX.test(activeVendorId))) ||
    (tab === 'customer' && ((activeCustomerId === 'ALL' && Boolean(receivableAccount?.id)) || UUID_REGEX.test(activeCustomerId))) ||
    (tab === 'general' && (activeAccountId === 'ALL' || UUID_REGEX.test(activeAccountId))) ||
    (tab === 'purchase' && (UUID_REGEX.test(purchaseAccountId) || purchaseAccounts.length > 0)) ||
    (tab === 'sales' && (UUID_REGEX.test(salesAccountId) || salesAccounts.length > 0)) ||
    (tab === 'expense' && (UUID_REGEX.test(expenseAccountId) || expenseAccounts.length > 0));

  const fetchActiveReport = () => {
    if (!fromDate || !toDate || !isLiveTab) return;
    let thunkPromise = null;
    if (tab === 'vendor' && activeVendorId === 'ALL' && payableAccount?.id) {
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: payableAccount.id,
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'vendor' && UUID_REGEX.test(activeVendorId)) {
      thunkPromise = dispatch(
        fetchPartyStatementThunk({
          partyId: activeVendorId,
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'customer' && activeCustomerId === 'ALL' && receivableAccount?.id) {
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: receivableAccount.id,
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'customer' && UUID_REGEX.test(activeCustomerId)) {
      thunkPromise = dispatch(
        fetchPartyStatementThunk({
          partyId: activeCustomerId,
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'purchase') {
      const isAll = purchaseAccountId === 'ALL';
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: isAll ? 'ALL' : purchaseAccountId,
          ...(isAll ? { accountIds: purchaseAccounts.map((a) => a.id).join(',') } : {}),
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'sales') {
      const isAll = salesAccountId === 'ALL';
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: isAll ? 'ALL' : salesAccountId,
          ...(isAll ? { accountIds: salesAccounts.map((a) => a.id).join(',') } : {}),
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (tab === 'expense') {
      const isAll = expenseAccountId === 'ALL';
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: isAll ? 'ALL' : expenseAccountId,
          ...(isAll ? { accountIds: expenseAccounts.map((a) => a.id).join(',') } : {}),
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    } else if (activeAccountId === 'ALL' || UUID_REGEX.test(activeAccountId)) {
      thunkPromise = dispatch(
        fetchLedgerReportThunk({
          accountId: activeAccountId,
          from: fromDate,
          to: toDate,
          includeClosing: includeClosing ? 'true' : 'false',
          page: livePage,
          pageSize: livePageSize,
        })
      );
    }

    if (thunkPromise) {
      thunkPromise
        .unwrap()
        .then(() => setReportError(''))
        .catch((err) => setReportError(err?.message || 'Unable to load ledger statement.'));
    }
  };

  useEffect(() => {
    fetchActiveReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tab,
    activeVendorId,
    activeCustomerId,
    activeAccountId,
    purchaseAccountId,
    salesAccountId,
    expenseAccountId,
    receivableAccount?.id,
    payableAccount?.id,
    purchaseAccounts.length,
    salesAccounts.length,
    expenseAccounts.length,
    fromDate,
    toDate,
    includeClosing,
    livePage,
    livePageSize,
  ]);

  // Legacy M2+ fallback data (e.g. Expense Ledger or before UUIDs load)
  const fallbackFiltered = useMemo(() => {
    if (tab === 'vendor') {
      return postings.filter(
        (p) =>
          p.partyType === 'vendor' &&
          p.accountId === ACCOUNT_IDS.PAYABLE &&
          (activeVendorId === 'ALL' || p.partyId === activeVendorId)
      );
    }
    if (tab === 'customer') {
      return postings.filter(
        (p) =>
          p.partyType === 'customer' &&
          p.accountId === ACCOUNT_IDS.RECEIVABLE &&
          (activeCustomerId === 'ALL' || p.partyId === activeCustomerId)
      );
    }
    if (tab === 'purchase') return postings.filter((p) => p.accountId === ACCOUNT_IDS.PURCHASE || p.accountId === ACCOUNT_IDS.PURCHASE_RETURN);
    if (tab === 'sales') return postings.filter((p) => p.accountId === ACCOUNT_IDS.SALES || p.accountId === ACCOUNT_IDS.SALES_RETURN);
    if (tab === 'expense') return postings.filter((p) => p.accountId.startsWith('acc-exp-') || p.accountId === ACCOUNT_IDS.FREIGHT_MANDI);
    return activeAccountId === 'ALL' ? postings : postings.filter((p) => p.accountId === activeAccountId);
  }, [postings, tab, activeVendorId, activeCustomerId, activeAccountId]);

  const ledgerCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const sideCtx = tab === 'vendor' ? 'vendor' : tab === 'customer' ? 'customer' : 'general';

  const liveColumns = [
    ledgerCol({
      key: 'entryDate',
      label: 'Date',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.entryDate),
    }),
    ledgerCol({
      key: 'entryNumber',
      label: 'Bill / Ref #',
      render: (r) => (
        <div className="flex flex-col">
          <span className="font-bold tabular-nums-slashed text-main">{r.entryNumber}</span>
          {r.sourceNumber && (
            <span className="text-[11px] text-muted tabular-nums-slashed">{r.sourceNumber}</span>
          )}
        </div>
      ),
    }),
    ledgerCol({
      key: 'voucherType',
      label: 'What',
      render: (r) => (
        <div className="flex items-center gap-1">
          <Badge tone={r.isReversal ? 'warning' : 'neutral'} className={COMPACT_BADGE}>
            {plainVoucherType(r.voucherType)}
          </Badge>
          {r.isReversed && (
            <Badge tone="danger" className={COMPACT_BADGE}>Cancelled</Badge>
          )}
        </div>
      ),
    }),
    ledgerCol({
      key: 'narration',
      label: 'Details',
      render: (r) => (
        <div>
          {renderTruncated(r.narration, 'max-w-[160px] xl:max-w-[260px] 2xl:max-w-[340px]')}
          {r.accountName &&
            ((tab === 'general' && activeAccountId === 'ALL') ||
              (tab === 'purchase' && purchaseAccountId === 'ALL') ||
              (tab === 'sales' && salesAccountId === 'ALL') ||
              (tab === 'expense' && expenseAccountId === 'ALL')) && (
              <span className="block text-[11px] font-medium text-accent">
                {plainAccountName(r.accountCode, r.accountName)}
              </span>
            )}
          {r.partyName && (tab === 'general' || tab === 'purchase' || tab === 'sales' || tab === 'expense' || (tab === 'vendor' && activeVendorId === 'ALL') || (tab === 'customer' && activeCustomerId === 'ALL')) && (
            <span className="block text-[11px] text-muted">
              {r.partyCode ? `${r.partyCode} · ` : ''}{r.partyName}
            </span>
          )}
        </div>
      ),
    }),
    ledgerCol({
      key: 'debit',
      label: tab === 'vendor' ? 'Paid to Vendor' : tab === 'customer' ? 'Bill Amount' : 'Money In / Cost',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) =>
        Number(r.debit) > 0 ? formatINR(rupeesStringToPaise(r.debit)) : '—',
    }),
    ledgerCol({
      key: 'credit',
      label: tab === 'vendor' ? 'Bill Amount' : tab === 'customer' ? 'Received' : 'Money Out / Income',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) =>
        Number(r.credit) > 0 ? formatINR(rupeesStringToPaise(r.credit)) : '—',
    }),
    ledgerCol({
      key: 'runningBalance',
      label: 'Balance Left',
      align: 'right',
      cellClassName: 'tabular-nums-slashed font-semibold',
      render: (r) =>
        r.runningBalance ? (
          <span>
            {formatINR(rupeesStringToPaise(r.runningBalance.amount))}{' '}
            <span className="text-[11px] text-muted">({plainSideLabel(r.runningBalance.side, sideCtx)})</span>
          </span>
        ) : (
          '—'
        ),
    }),
  ];

  const fallbackColumns = [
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
      <PageHeader
        title="Party & Account Statements"
        subtitle="Simple history of money to pay vendors, money to collect from customers, purchases, sales, and expenses"
        actions={
          isLiveTab && (
            <Button size="sm" variant="outline" icon={LuRefreshCw} onClick={fetchActiveReport} disabled={loading}>
              Refresh
            </Button>
          )
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setLivePage(1);
          setFilter('page', 1);
        }}
        className="mb-4"
        tabs={[
          { key: 'vendor', label: 'Vendors (To Pay)' },
          { key: 'customer', label: 'Customers (To Collect)' },
          { key: 'general', label: 'All Accounts' },
          { key: 'purchase', label: 'Purchases' },
          { key: 'sales', label: 'Sales' },
          { key: 'expense', label: 'Expenses' },
        ]}
      />

      {/* Selection & Date Range Controls */}
      <Card className="mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          {tab === 'vendor' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Vendor / Transporter"
                value={activeVendorId}
                onChange={(e) => {
                  setVendorId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Vendors & Transporters' },
                  ...uuidCreditors.map((v) => ({
                    value: v.id,
                    label: `${v.code ? `${v.code} · ` : ''}${v.name}${v.type === 'TRANSPORTER' ? ' [Transporter]' : ''}`,
                  })),
                ]}
              />
            </div>
          )}
          {tab === 'customer' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Customer"
                value={activeCustomerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Customers' },
                  ...uuidCustomers.map((c) => ({
                    value: c.id,
                    label: `${c.code ? `${c.code} · ` : ''}${c.name}`,
                  })),
                ]}
              />
            </div>
          )}
          {tab === 'general' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Ledger Account"
                value={activeAccountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Accounts' },
                  ...ledgerAccounts.map((a) => ({
                    value: a.id,
                    label: `${plainAccountName(a.code, a.name)} (${a.code})`,
                  })),
                ]}
              />
            </div>
          )}
          {tab === 'purchase' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Purchase Account"
                value={purchaseAccountId}
                onChange={(e) => {
                  setPurchaseAccountId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Purchase Accounts (Bought & Returned)' },
                  ...purchaseAccounts.map((a) => ({
                    value: a.id,
                    label: `${plainAccountName(a.code, a.name)} (${a.code})`,
                  })),
                ]}
              />
            </div>
          )}
          {tab === 'sales' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Sales Account"
                value={salesAccountId}
                onChange={(e) => {
                  setSalesAccountId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Sales Accounts (Sold & Returned)' },
                  ...salesAccounts.map((a) => ({
                    value: a.id,
                    label: `${plainAccountName(a.code, a.name)} (${a.code})`,
                  })),
                ]}
              />
            </div>
          )}
          {tab === 'expense' && (
            <div className="lg:col-span-2">
              <Select
                label="Select Expense Account"
                value={expenseAccountId}
                onChange={(e) => {
                  setExpenseAccountId(e.target.value);
                  setLivePage(1);
                }}
                options={[
                  { value: 'ALL', label: 'All Expenses' },
                  ...expenseAccounts.map((a) => ({
                    value: a.id,
                    label: `${plainAccountName(a.code, a.name)} (${a.code})`,
                  })),
                ]}
              />
            </div>
          )}

          <Input
            label="From Date"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDateOverride(e.target.value);
              setLivePage(1);
            }}
          />
          <Input
            label="To Date"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setLivePage(1);
            }}
          />
          <label className="flex items-center gap-2 text-xs text-muted pb-2 cursor-pointer select-none lg:col-span-4">
            <input
              type="checkbox"
              checked={includeClosing}
              onChange={(e) => {
                setIncludeClosing(e.target.checked);
                setLivePage(1);
              }}
              className="h-4 w-4 accent-truffle"
            />
            Include Year-End Closing Entries
          </label>
        </div>
      </Card>

      {reportError && (() => {
        const permMatch = String(reportError).match(/Missing required permission:\s*([a-zA-Z0-9_.]+)/i);
        if (permMatch) {
          return (
            <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-400/60 bg-amber-50/90 p-3.5 text-xs text-amber-950">
              <LuShieldAlert className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-bold text-amber-950">Access Restricted — Permission Required</p>
                <p className="text-amber-900">
                  Your current role does not have permission (<code className="rounded bg-amber-200/70 px-1 py-0.5 font-mono text-[11px]">{permMatch[1]}</code>) to view ledger statements. Please contact your <strong>Mill Owner / Administrator</strong> to enable <em>View Trial Balance, P&amp;L &amp; Balance Sheet</em> in Roles &amp; Permissions.
                </p>
              </div>
            </div>
          );
        }
        return (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            <LuCircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{reportError}</span>
          </div>
        );
      })()}

      {isLiveTab ? (
        <>
          {ledgerReport && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4 text-xs">
              <div className="rounded-xl border border-border bg-surface p-3">
                <span className="text-muted block">Starting Balance (before {formatDate(ledgerReport.from)})</span>
                <span className="text-base font-bold text-main num mt-0.5 block">
                  {formatINR(rupeesStringToPaise(ledgerReport.openingBalance?.amount))}{' '}
                  <Badge tone="neutral">{plainSideLabel(ledgerReport.openingBalance?.side, sideCtx)}</Badge>
                </span>
              </div>
              <div className="rounded-xl border border-border bg-surface p-3">
                <span className="text-muted block">
                  {tab === 'vendor' ? 'Total Paid to Vendor' : tab === 'customer' ? 'Total Billed to Customer' : 'Total Added / Cost'}
                </span>
                <span className="text-base font-bold text-main num mt-0.5 block">
                  {formatINR(rupeesStringToPaise(ledgerReport.periodTotals?.debit))}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-surface p-3">
                <span className="text-muted block">
                  {tab === 'vendor' ? 'Total Vendor Bills' : tab === 'customer' ? 'Total Received' : 'Total Out / Income'}
                </span>
                <span className="text-base font-bold text-main num mt-0.5 block">
                  {formatINR(rupeesStringToPaise(ledgerReport.periodTotals?.credit))}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-surface-alt/50 p-3">
                <span className="text-muted block">Remaining Balance (as of {formatDate(ledgerReport.to)})</span>
                <span className="text-base font-bold text-main num mt-0.5 block">
                  {formatINR(rupeesStringToPaise(ledgerReport.closingBalance?.amount))}{' '}
                  <Badge tone="info">{plainSideLabel(ledgerReport.closingBalance?.side, sideCtx)}</Badge>
                </span>
              </div>
            </div>
          )}

          <DataTable
            columns={liveColumns}
            data={ledgerReport?.lines || []}
            serverSide
            total={ledgerReportMeta?.total ?? (ledgerReport?.lines?.length || 0)}
            page={livePage}
            pageSize={livePageSize}
            onPageChange={setLivePage}
            onPageSizeChange={(size) => {
              setLivePageSize(size);
              setLivePage(1);
            }}
            pageSizeOptions={[15, 25, 50, 100]}
            alwaysShowPagination
            loading={loading}
            itemLabel="entries"
            scrollClassName="overflow-x-auto"
            exportFileName={`mill-erp-${tab}-ledger`}
          />
        </>
      ) : (
        <DataTable
          columns={fallbackColumns}
          data={fallbackFiltered}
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
      )}
    </div>
  );
}
