import { useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuEye, LuPencil, LuRefreshCw } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk } from '@/store/thunks/masterThunks';
import { fetchSalesInvoicesThunk } from '@/store/thunks/salesFinanceThunks';
import { INVOICE_STATUSES, TODAY_ISO } from '@/utils/constants';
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
const invCol = (col) => alignCol(col, COL_OPTS);

export default function InvoiceListPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();

  const invoices = useSelector((state) => state.salesFinance.invoices);
  const loading = useSelector((state) => state.salesFinance.loading);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    status: 'ALL',
    sortBy: 'date',
    sortDir: 'desc',
    pageSize: 12,
  });

  const loadList = () => {
    const params = { pageSize: 100 };
    if (filters.status === 'Overdue') params.overdueOnly = 'true';
    else if (filters.status === 'Draft') params.status = 'DRAFT';
    else if (filters.status === 'Pending Approval') params.status = 'PENDING_APPROVAL';
    else if (filters.status === 'Issued') params.paymentStatus = 'UNPAID';
    else if (filters.status === 'Partially Paid') params.paymentStatus = 'PARTIAL';
    else if (filters.status === 'Paid') params.paymentStatus = 'PAID';
    else if (filters.status === 'Cancelled') params.status = 'CANCELLED';
    if (filters.q) params.q = filters.q;
    dispatch(fetchSalesInvoicesThunk(params));
  };

  useEffect(() => {
    if (can('customers.view')) {
      dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    }
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.q]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    const today = new Date().toISOString().slice(0, 10) || TODAY_ISO;
    return invoices
      .map((inv) => {
        const customerName = inv.customer?.name || customersMap[inv.customerId]?.name || inv.customerId;
        const receivedPaise = inv.receivedPaise ?? 0;
        const balancePaise = inv.balancePaise ?? Math.max(0, (inv.grandTotalPaise || 0) - receivedPaise);
        const isOverdue =
          inv.rawStatus === 'APPROVED' &&
          inv.paymentStatus !== 'PAID' &&
          balancePaise > 0 &&
          inv.dueDate &&
          inv.dueDate < today;
        return {
          ...inv,
          customerName,
          receivedPaise,
          balancePaise,
          displayStatus: isOverdue ? 'Overdue' : inv.status,
        };
      })
      .filter((inv) => {
        if (filters.status === 'Overdue' && inv.displayStatus !== 'Overdue') return false;
        if (filters.status !== 'ALL' && filters.status !== 'Overdue' && inv.status !== filters.status) return false;
        if (
          q &&
          !(inv.invoiceNumber || '').toLowerCase().includes(q) &&
          !(inv.customerName || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [invoices, customersMap, filters]);

  const canCreate = canAny(['sales.invoice.create', 'sales.create']);
  const canEdit = canAny(['sales.invoice.update', 'sales.edit']);
  const canExport = canAny(['sales.export', 'sales.invoice.view.all', 'sales.view']);

  const columns = [
    invCol({
      key: 'invoiceNumber',
      label: 'Invoice #',
      sortable: true,
      render: (r) => <span className="font-bold tabular-nums-slashed">{r.invoiceNumber || 'DRAFT'}</span>,
    }),
    invCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    invCol({ key: 'dueDate', label: 'Due Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.dueDate) }),
    invCol({ key: 'customerName', label: 'Customer', sortable: true, render: (r) => renderTruncated(r.customerName, 'max-w-[90px] xl:max-w-[165px]') }),
    invCol({
      key: 'grandTotalPaise',
      label: 'Grand Total',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.grandTotalPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.grandTotalPaise || 0), 0)),
    }),
    invCol({
      key: 'receivedPaise',
      label: 'Received',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatINR(r.receivedPaise),
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.receivedPaise || 0), 0)),
    }),
    invCol({
      key: 'balancePaise',
      label: 'Balance Due',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className={r.balancePaise > 0 ? 'text-warning font-bold' : 'text-success'}>{formatINR(r.balancePaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.balancePaise || 0), 0)),
    }),
    invCol({ key: 'displayStatus', label: 'Status', render: (r) => <Badge status={r.displayStatus} className={COMPACT_BADGE} /> }),
    invCol({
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
            aria-label="View invoice"
            title="View"
            onClick={() => navigate(`/sales/invoices/${r.id}`)}
          />
          {canEdit && (r.rawStatus === 'DRAFT' || r.rawStatus === 'RETURNED') && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuPencil}
              aria-label="Edit invoice"
              title="Edit"
              onClick={() => navigate(`/sales/invoices/${r.id}/edit`)}
            />
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Sales Invoices"
        subtitle="Customer billing with GST (CGST+SGST / IGST), credit-limit checks, PDF sharing, and settlement tracking"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadList}>
              Refresh
            </Button>
            {canCreate && (
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/sales/invoices/new')}>
                New Sales Invoice
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search invoice # or customer..." onReset={resetFilters}>
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Statuses' },
            { value: 'Overdue', label: 'Overdue' },
            ...INVOICE_STATUSES.map((s) => ({ value: s, label: s })),
            { value: 'Pending Approval', label: 'Pending Approval' },
          ]}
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
        itemLabel="invoices"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) => navigate(`/sales/invoices/${r.id}`)}
        showTotals
        exportFileName={canExport ? 'mill-erp-invoices' : undefined}
      />
    </div>
  );
}
