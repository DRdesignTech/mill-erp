import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPlus, LuEye, LuPencil } from 'react-icons/lu';
import { customersSelectors } from '@/store/slices/mastersSlice';
import { selectInvoiceBalances } from '@/store/selectors/erpSelectors';
import { INVOICE_STATUSES } from '@/utils/constants';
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
  const navigate = useNavigate();
  const { can } = usePermission();
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const invBalances = useSelector(selectInvoiceBalances);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ status: 'ALL', sortBy: 'date', sortDir: 'desc', pageSize: 8 });

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return invoices
      .map((inv) => {
        const bal = invBalances[inv.id] || { receivedPaise: 0, balancePaise: inv.grandTotalPaise, isOverdue: false };
        return {
          ...inv,
          customerName: customersMap[inv.customerId]?.name || inv.customerId,
          receivedPaise: bal.receivedPaise,
          balancePaise: bal.balancePaise,
          displayStatus: bal.isOverdue ? 'Overdue' : inv.status,
        };
      })
      .filter((inv) => {
        if (filters.status === 'Overdue' && inv.displayStatus !== 'Overdue') return false;
        else if (filters.status !== 'ALL' && filters.status !== 'Overdue' && inv.status !== filters.status) return false;
        if (q && !inv.invoiceNumber.toLowerCase().includes(q) && !inv.customerName.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [invoices, customersMap, invBalances, filters]);

  const columns = [
    invCol({ key: 'invoiceNumber', label: 'Invoice #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.invoiceNumber}</span> }),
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
      footer: (list) => formatINR(list.reduce((s, r) => s + r.grandTotalPaise, 0)),
    }),
    invCol({
      key: 'receivedPaise',
      label: 'Received',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatINR(r.receivedPaise),
      footer: (list) => formatINR(list.reduce((s, r) => s + r.receivedPaise, 0)),
    }),
    invCol({
      key: 'balancePaise',
      label: 'Balance Due',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className={r.balancePaise > 0 ? 'text-warning font-bold' : 'text-success'}>{formatINR(r.balancePaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + r.balancePaise, 0)),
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
          {can('sales.edit') && r.status === 'Draft' && (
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
        subtitle="Customer billing with GST (CGST+SGST / IGST), mode of payment, RRN/UTR, and partial receipt tracking"
        actions={
          can('sales.create') && (
            <Button size="sm" icon={LuPlus} onClick={() => navigate('/sales/invoices/new')}>
              New Sales Invoice
            </Button>
          )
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
        itemLabel="invoices"
        scrollClassName="overflow-x-auto"
        onRowClick={(r) => navigate(`/sales/invoices/${r.id}`)}
        showTotals
        exportFileName={can('sales.export') ? 'mill-erp-invoices' : undefined}
      />
    </div>
  );
}
