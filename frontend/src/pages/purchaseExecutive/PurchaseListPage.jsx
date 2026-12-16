import { useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuFileSpreadsheet, LuEye, LuPencil, LuRefreshCw, LuShoppingCart, LuClock, LuCircleCheck } from 'react-icons/lu';
import { vendorsSelectors, fetchPartiesThunk } from '@/store/slices/mastersSlice';
import { fetchPurchasesThunk, fetchPurchaseSummaryThunk } from '@/store/thunks/purchaseThunks';
import { PURCHASE_STATUSES, PAYMENT_STATUSES } from '@/utils/constants';
import { formatINR, formatCompactINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import StatCard from '@/components/shared/StatCard';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const COL_OPTS = {
  cellClass: '!px-1 py-2 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-1 py-2.5 text-[13px] whitespace-nowrap',
};
const COMPACT_BADGE = '!px-1 !py-0.5 !text-[10px] !gap-0.5 [&>svg]:h-2.5 [&>svg]:w-2.5';
const purchaseCol = (col) => alignCol(col, COL_OPTS);

const STATUS_TO_API = {
  Draft: 'DRAFT',
  'Pending Approval': 'PENDING_APPROVAL',
  Approved: 'APPROVED',
  Rejected: 'REJECTED',
  Returned: 'RETURNED',
  Cancelled: 'CANCELLED',
};

const PAYMENT_TO_API = {
  Unpaid: 'UNPAID',
  'Partially Paid': 'PARTIAL',
  Paid: 'PAID',
};

const SOURCE_TO_API = {
  Manual: 'MANUAL',
  Excel: 'EXCEL_IMPORT',
};

export default function PurchaseListPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const purchases = useSelector((state) => state.purchases.purchases);
  const summary = useSelector((state) => state.purchases.purchaseSummary);
  const loading = useSelector((state) => state.purchases.loading);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    status: 'ALL',
    paymentStatus: 'ALL',
    source: 'ALL',
    sortBy: 'date',
    sortDir: 'desc',
    pageSize: 12,
  });

  const loadData = () => {
    const query = { pageSize: 100 };
    if (filters.status !== 'ALL' && STATUS_TO_API[filters.status]) query.status = STATUS_TO_API[filters.status];
    if (filters.paymentStatus !== 'ALL' && PAYMENT_TO_API[filters.paymentStatus]) {
      query.paymentStatus = PAYMENT_TO_API[filters.paymentStatus];
    }
    if (filters.source !== 'ALL' && SOURCE_TO_API[filters.source]) query.source = SOURCE_TO_API[filters.source];
    if (filters.q.trim()) query.q = filters.q.trim();
    dispatch(fetchPurchasesThunk(query));
    dispatch(fetchPurchaseSummaryThunk());
  };

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.paymentStatus, filters.source]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return purchases
      .map((p) => {
        const firstLine = p.lines?.[0];
        return {
          ...p,
          vendorName: p.vendor?.name || vendorsMap[p.vendorId]?.name || p.vendorId,
          primaryProduct: firstLine?.product?.name || firstLine?.productName || '—',
          totalWeightKg: (p.lines || []).reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
        };
      })
      .filter((p) => {
        if (filters.status !== 'ALL' && p.status !== filters.status) return false;
        if (filters.paymentStatus !== 'ALL' && p.paymentStatus !== filters.paymentStatus) return false;
        if (filters.source !== 'ALL' && p.source !== filters.source) return false;
        if (
          q &&
          !String(p.voucherNumber || '').toLowerCase().includes(q) &&
          !String(p.vendorName || '').toLowerCase().includes(q) &&
          !String(p.primaryProduct || '').toLowerCase().includes(q) &&
          !String(p.billNumber || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [purchases, vendorsMap, filters]);

  const kpi = useMemo(() => {
    if (summary?.byStatus) {
      const byStatus = summary.byStatus;
      const approved = byStatus.APPROVED || {};
      const pending = byStatus.PENDING_APPROVAL || {};
      const draft = byStatus.DRAFT || {};
      return {
        approvedCount: Number(approved.count || 0),
        approvedPaise: toPaise(approved.netPayable || 0),
        pendingCount: Number(pending.count || 0),
        pendingPaise: toPaise(pending.netPayable || 0),
        draftCount: Number(draft.count || 0),
      };
    }
    return {
      approvedCount: purchases.filter((p) => p.status === 'Approved').length,
      approvedPaise: purchases.filter((p) => p.status === 'Approved').reduce((s, p) => s + (p.finalAmountPaise || 0), 0),
      pendingCount: purchases.filter((p) => p.status === 'Pending Approval').length,
      pendingPaise: purchases.filter((p) => p.status === 'Pending Approval').reduce((s, p) => s + (p.finalAmountPaise || 0), 0),
      draftCount: purchases.filter((p) => p.status === 'Draft').length,
    };
  }, [summary, purchases]);

  const columns = [
    purchaseCol({
      key: 'voucherNumber',
      label: 'Voucher #',
      sortable: true,
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span>,
    }),
    purchaseCol({
      key: 'date',
      label: 'Date',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDate(r.date),
    }),
    purchaseCol({
      key: 'vendorName',
      label: 'Vendor',
      sortable: true,
      render: (r) => renderTruncated(r.vendorName, 'max-w-[64px] xl:max-w-[135px] 2xl:max-w-[180px]'),
    }),
    purchaseCol({
      key: 'primaryProduct',
      label: 'Variety',
      render: (r) =>
        renderTruncated(
          `${r.primaryProduct}${r.lines?.length > 1 ? ` +${r.lines.length - 1}` : ''}`,
          'max-w-[62px] xl:max-w-[125px] 2xl:max-w-[170px]'
        ),
    }),
    purchaseCol({
      key: 'totalWeightKg',
      label: 'Weight',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${r.totalWeightKg.toFixed(1)} KG`,
    }),
    purchaseCol({
      key: 'finalAmountPaise',
      label: 'Final Amt',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.finalAmountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.finalAmountPaise || 0), 0)),
    }),
    purchaseCol({ key: 'source', label: 'Source', render: (r) => <Badge status={r.source} className={COMPACT_BADGE} /> }),
    purchaseCol({ key: 'status', label: 'Approval', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
    purchaseCol({ key: 'paymentStatus', label: 'Payment', render: (r) => <Badge status={r.paymentStatus} className={COMPACT_BADGE} /> }),
    purchaseCol({
      key: 'actions',
      label: 'Action',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuEye}
            aria-label="View purchase"
            title="View"
            onClick={() => navigate(`/purchases/${r.id}`)}
          />
          {canAny(['purchases.edit', 'purchases.update']) && (r.status === 'Draft' || r.status === 'Returned') && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuPencil}
              aria-label="Edit purchase"
              title="Edit"
              onClick={() => navigate(`/purchases/${r.id}/edit`)}
            />
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Purchase Vouchers"
        subtitle="Mandi & vendor procurement entries from manual entry and Excel automation"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadData}>
              Refresh
            </Button>
            {canAny(['imports.create', 'imports.purchases.upload']) && (
              <Button variant="outline" size="sm" icon={LuFileSpreadsheet} onClick={() => navigate('/purchase-imports/new')}>
                Upload Excel
              </Button>
            )}
            {can('purchases.create') && (
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/purchases/new')}>
                New Purchase
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <StatCard
          label="Approved Purchases"
          value={formatCompactINR(kpi.approvedPaise)}
          subtext={`${kpi.approvedCount} voucher(s) • ${formatINR(kpi.approvedPaise)}`}
          icon={LuCircleCheck}
          tone="success"
        />
        <StatCard
          label="Pending Approval"
          value={kpi.pendingCount}
          subtext={formatINR(kpi.pendingPaise)}
          icon={LuClock}
          tone="warning"
        />
        <StatCard
          label="Draft Vouchers"
          value={kpi.draftCount}
          subtext="Saved, not yet submitted"
          icon={LuShoppingCart}
          tone="info"
        />
      </div>

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search voucher #, bill #, vendor, variety..." onReset={resetFilters}>
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[{ value: 'ALL', label: 'All Approval Status' }, ...PURCHASE_STATUSES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          value={filters.paymentStatus}
          onChange={(e) => setFilter('paymentStatus', e.target.value)}
          options={[{ value: 'ALL', label: 'All Payment Status' }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          value={filters.source}
          onChange={(e) => setFilter('source', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Sources' },
            { value: 'Manual', label: 'Manual' },
            { value: 'Excel', label: 'Excel' },
          ]}
        />
      </FilterBar>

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
        itemLabel="vouchers"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) => navigate(`/purchases/${r.id}`)}
        showTotals
        exportFileName={can('purchases.export') ? 'mill-erp-purchases' : undefined}
      />
    </div>
  );
}
