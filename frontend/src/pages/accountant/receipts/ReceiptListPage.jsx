import { useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuEye, LuPaperclip, LuRefreshCw } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { fetchReceiptsThunk } from '@/store/thunks/salesFinanceThunks';
import { toApiMode } from '@/services/salesFinanceService';
import { PAYMENT_MODES, VOUCHER_STATUSES } from '@/utils/constants';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const COL_OPTS = {
  cellClass: '!px-1 py-2 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-1 py-2.5 text-[13px] whitespace-nowrap',
};
const rctCol = (col) => alignCol(col, COL_OPTS);

const UI_STATUS_TO_API = {
  Draft: 'DRAFT',
  'Pending Approval': 'PENDING_APPROVAL',
  Approved: 'APPROVED',
  Rejected: 'REJECTED',
  Cancelled: 'CANCELLED',
};

export default function ReceiptListPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const receipts = useSelector((state) => state.salesFinance.receipts);
  const loading = useSelector((state) => state.salesFinance.loading);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    status: 'ALL',
    mode: 'ALL',
    sortBy: 'date',
    sortDir: 'desc',
    pageSize: 12,
  });

  const loadList = () => {
    const params = { pageSize: 100 };
    if (filters.status !== 'ALL') params.status = UI_STATUS_TO_API[filters.status] || filters.status;
    if (filters.mode !== 'ALL') params.paymentMode = toApiMode(filters.mode);
    if (filters.q) params.q = filters.q;
    dispatch(fetchReceiptsThunk(params));
  };

  useEffect(() => {
    if (can('customers.view')) {
      dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    }
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.mode, filters.q]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return receipts
      .map((r) => {
        const customerName = r.customer?.name || customersMap[r.customerId]?.name || r.customerId;
        const firstTarget = r.allocations?.[0]?.targetNumber || r.invoiceNumber || (r.allocatedPaise > 0 ? 'Allocated' : 'On Account / Advance');
        const proofCount = r.attachmentCount ?? (r.attachments || []).length;
        return {
          ...r,
          customerName,
          invoiceNumber: firstTarget,
          proofCount,
        };
      })
      .filter((r) => {
        if (filters.status !== 'ALL' && r.status !== filters.status) return false;
        if (filters.mode !== 'ALL' && r.mode !== filters.mode) return false;
        if (
          q &&
          !(r.receiptNumber || '').toLowerCase().includes(q) &&
          !(r.customerName || '').toLowerCase().includes(q) &&
          !(r.utr || '').toLowerCase().includes(q) &&
          !(r.rrn || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [receipts, customersMap, filters]);

  const columns = [
    rctCol({ key: 'receiptNumber', label: 'Receipt #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.receiptNumber || 'DRAFT'}</span> }),
    rctCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    rctCol({ key: 'customerName', label: 'Customer', sortable: true, render: (r) => renderTruncated(r.customerName, 'max-w-[64px] xl:max-w-[125px] 2xl:max-w-[170px]') }),
    rctCol({ key: 'invoiceNumber', label: 'Inv Ref', cellClassName: 'tabular-nums-slashed', render: (r) => renderTruncated(r.invoiceNumber, 'max-w-[70px] xl:max-w-[115px]') }),
    rctCol({ key: 'mode', label: 'Mode' }),
    rctCol({
      key: 'utr',
      label: 'RRN / UTR',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => renderTruncated(r.utr || r.rrn || r.transactionId || '—', 'max-w-[70px] xl:max-w-[125px]'),
    }),
    rctCol({
      key: 'proofCount',
      label: 'Proof',
      align: 'center',
      render: (r) =>
        r.proofCount > 0 ? (
          <span className="inline-flex items-center gap-0.5 text-xs font-medium text-accent">
            <LuPaperclip className="h-3 w-3" /> {r.proofCount}
          </span>
        ) : (
          '—'
        ),
    }),
    rctCol({
      key: 'amountPaise',
      label: 'Amount',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.amountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.amountPaise || 0), 0)),
    }),
    rctCol({
      key: 'reconciled',
      label: 'Bank',
      render: (r) => (
        <Badge status={r.reconciled ? 'Matched' : 'Not reconciled'} className={COMPACT_BADGE}>
          {r.reconciled ? 'Reconciled' : 'Not reconciled'}
        </Badge>
      ),
    }),
    rctCol({ key: 'status', label: 'Approval', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    rctCol({
      key: 'actions',
      label: 'View',
      align: 'right',
      noExport: true,
      render: (r) => (
        <Button
          size="xs"
          variant="ghost"
          className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
          icon={LuEye}
          aria-label="View receipt"
          title="View"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/receipts/${r.id}`);
          }}
        />
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Customer Receipts & Payment Screenshots"
        subtitle="Record incoming payments with RRN/UTR & screenshot proofs. Bank verification happens separately in Bank Reconciliation."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadList}>
              Refresh
            </Button>
            {can('receipts.create') && (
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/receipts/new')}>
                New Receipt
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search receipt #, customer, UTR, RRN..." onReset={resetFilters}>
        <Select
          value={filters.mode}
          onChange={(e) => setFilter('mode', e.target.value)}
          options={[{ value: 'ALL', label: 'All Modes' }, ...PAYMENT_MODES.map((m) => ({ value: m, label: m }))]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[{ value: 'ALL', label: 'All Statuses' }, ...VOUCHER_STATUSES.map((s) => ({ value: s, label: s }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="receipts"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) => navigate(`/receipts/${r.id}`)}
        showTotals
        exportFileName="mill-erp-receipts"
      />
    </div>
  );
}
