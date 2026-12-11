import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuPackage, LuTriangleAlert, LuArrowRightLeft } from 'react-icons/lu';
import { selectStockData } from '@/store/selectors/erpSelectors';
import { formatINR } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function StockOverviewPage() {
  const navigate = useNavigate();
  const { can } = usePermission();
  const stockData = useSelector(selectStockData);
  const categories = useSelector((state) => state.masters.categories);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    category: 'ALL',
    lowOnly: 'ALL',
    sortBy: 'name',
    sortDir: 'asc',
    pageSize: 8,
  });

  const totalKg = useMemo(() => stockData.productStocks.reduce((s, p) => s + p.qtyKg, 0), [stockData]);
  const totalValuePaise = useMemo(() => stockData.productStocks.reduce((s, p) => s + p.stockValuePaise, 0), [stockData]);
  const lowStockCount = useMemo(() => stockData.productStocks.filter((p) => p.isLowStock).length, [stockData]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return stockData.productStocks.filter((p) => {
      if (filters.category !== 'ALL' && p.category !== filters.category) return false;
      if (filters.lowOnly === 'LOW' && !p.isLowStock) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stockData.productStocks, filters]);

  const columns = [
    alignCol({ key: 'sku', label: 'SKU', cellClassName: 'tabular-nums-slashed font-medium' }),
    alignCol({ key: 'name', label: 'Product Variety', sortable: true, render: (r) => <span className="font-bold">{renderTruncated(r.name, 'max-w-[110px] xl:max-w-[200px]')}</span> }),
    alignCol({ key: 'category', label: 'Category', sortable: true, render: (r) => renderTruncated(r.category, 'max-w-[80px] xl:max-w-[130px]') }),
    alignCol({
      key: 'qtyKg',
      label: 'Avail (KG)',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${r.qtyKg.toFixed(1)} KG`,
      footer: (list) => `${list.reduce((s, r) => s + r.qtyKg, 0).toFixed(1)} KG`,
    }),
    alignCol({
      key: 'qtyQuintals',
      label: 'Quintals',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${r.qtyQuintals.toFixed(1)} Qtl`,
    }),
    alignCol({
      key: 'minStockKg',
      label: 'Min Level',
      align: 'right',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => `${Number(r.minStockKg).toFixed(0)} KG`,
    }),
    alignCol({
      key: 'stockValuePaise',
      label: 'Est. Value',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed font-medium',
      render: (r) => formatINR(r.stockValuePaise),
      footer: (list) => formatINR(list.reduce((s, r) => s + r.stockValuePaise, 0)),
    }),
    alignCol({
      key: 'isLowStock',
      label: 'Stock Health',
      render: (r) => (
        <Badge status={r.isLowStock ? 'Low Stock' : 'Active'} className={COMPACT_BADGE}>
          {r.isLowStock ? 'Low Stock' : 'Healthy'}
        </Badge>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Inventory & Stock Overview"
        subtitle="Real-time stock computed from opening stock, delivered pickups, sales dispatches, transfers, and milling batches"
        actions={
          can('inventory.edit') && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={LuArrowRightLeft} onClick={() => navigate('/inventory/transfers')}>
                Transfers &amp; Adjustments
              </Button>
              <Button size="sm" onClick={() => navigate('/inventory/movements')}>
                Inward / Outward
              </Button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <StatCard label="Total Available Stock" value={`${(totalKg / 100).toFixed(2)} Qtl`} subtext={`${totalKg.toFixed(3)} KG across 3 godowns`} icon={LuPackage} />
        <StatCard label="Estimated Stock Valuation" value={formatINR(totalValuePaise)} subtext="At standard variety rates" tone="info" />
        <StatCard
          label="Low-Stock Alerts"
          value={`${lowStockCount} Varieties`}
          subtext="At or below minimum reorder level"
          tone={lowStockCount > 0 ? 'danger' : 'success'}
          icon={LuTriangleAlert}
        />
      </div>

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search variety or SKU..." onReset={resetFilters}>
        <Select
          value={filters.category}
          onChange={(e) => setFilter('category', e.target.value)}
          options={[{ value: 'ALL', label: 'All Categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
        />
        <Select
          value={filters.lowOnly}
          onChange={(e) => setFilter('lowOnly', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Stock Health' },
            { value: 'LOW', label: 'Low Stock Only' },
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
        itemLabel="varieties"
        scrollClassName="overflow-x-auto"
        showTotals
        exportFileName="mill-erp-stock-overview"
      />
    </div>
  );
}
