import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuPrinter, LuChartBar, LuArrowLeft, LuDownload } from 'react-icons/lu';
import { REPORT_DEFINITIONS } from '@/utils/reportConfigs';
import { insightService } from '@/services/insightService';
import { triggerBlobDownload } from '@/services/apiClient';
import { pushToast } from '@/store/actions';
import * as salesFinanceService from '@/services/salesFinanceService';
import { rupeesStringToPaise } from '@/services/accountingService';
import {
  fetchSalesInvoicesThunk,
  fetchReceiptsThunk,
  fetchPaymentsThunk,
  fetchExpensesThunk,
} from '@/store/thunks/salesFinanceThunks';
import { fetchProfitAndLossThunk } from '@/store/slices/accountingSlice';
import { fetchPurchasesThunk } from '@/store/thunks/purchaseThunks';
import { fetchPickupsThunk } from '@/store/thunks/pickupThunks';
import { fetchProductionBatchesThunk } from '@/store/slices/inventorySlice';
import { fetchStockOverviewThunk } from '@/store/thunks/inventoryThunks';
import { fetchProductsThunk } from '@/store/thunks/masterThunks';
import {
  vendorsSelectors,
  customersSelectors,
  productsSelectors,
} from '@/store/slices/mastersSlice';
import {
  selectStockData,
  selectVendorBalances,
  selectCustomerBalances,
  selectFinancialStatements,
} from '@/store/selectors/erpSelectors';
import { PAYMENT_MODES, TODAY_ISO } from '@/utils/constants';
import { formatINR, toPaise } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import DataTable from '@/components/shared/DataTable';
import DateRangePicker from '@/components/shared/DateRangePicker';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';

export default function ReportsPage() {
  const { type } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can } = usePermission();

  const visibleReports = useMemo(
    () => REPORT_DEFINITIONS.filter((r) => can('reports.finance') || can(r.perm)),
    [can]
  );

  const activeConfig = visibleReports.find((r) => r.key === type) || null;
  const [liveCustOutstanding, setLiveCustOutstanding] = useState([]);
  const [liveVendOutstanding, setLiveVendOutstanding] = useState([]);
  const [liveExpByCat, setLiveExpByCat] = useState([]);
  const pnlLive = useSelector((state) => state.accounting.profitAndLoss);

  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const purchases = useSelector((state) => state.purchases.purchases);
  const pickups = useSelector((state) => state.pickups.pickups);
  const production = useSelector((state) => state.inventory.productionBatches);
  const stockOverview = useSelector((state) => state.inventory.stockOverview || []);
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const receipts = useSelector((state) => state.salesFinance.receipts);
  const payments = useSelector((state) => state.salesFinance.payments);
  const expenses = useSelector((state) => state.salesFinance.expenses);
  const bankStatements = useSelector((state) => state.accounting.bankStatements);
  const stockData = useSelector(selectStockData);
  const vendorBal = useSelector(selectVendorBalances);
  const customerBal = useSelector(selectCustomerBalances);
  const fs = useSelector(selectFinancialStatements);

  const [fromDate, setFromDate] = useState('2026-06-01');
  const [toDate, setToDate] = useState(TODAY_ISO);
  const [vendorId, setVendorId] = useState('ALL');
  const [customerId, setCustomerId] = useState('ALL');
  const [productId, setProductId] = useState('ALL');
  const [mode, setMode] = useState('ALL');
  const [employee, setEmployee] = useState('ALL');
  const [vehicle, setVehicle] = useState('');
  const [status, setStatus] = useState('ALL');
  const [groupBy, setGroupBy] = useState('');
  const { filters, setFilter, setSort } = useTableFilters({ pageSize: 12 });

  const GROUP_BY_OPTIONS = {
    purchase: [
      { value: '', label: 'Detailed Rows' },
      { value: 'DATE', label: 'By Date' },
      { value: 'MONTH', label: 'By Month' },
      { value: 'VENDOR', label: 'By Vendor' },
    ],
    sales: [
      { value: '', label: 'Detailed Rows' },
      { value: 'CUSTOMER', label: 'By Customer' },
      { value: 'DATE', label: 'By Date' },
      { value: 'MONTH', label: 'By Month' },
    ],
    pickup: [
      { value: '', label: 'Detailed Rows' },
      { value: 'VEHICLE', label: 'By Vehicle' },
      { value: 'VENDOR', label: 'By Vendor' },
      { value: 'DATE', label: 'By Date' },
    ],
    payment: [
      { value: '', label: 'Detailed Rows' },
      { value: 'DATE', label: 'By Date' },
      { value: 'MODE', label: 'By Payment Mode' },
    ],
    receipt: [
      { value: '', label: 'Detailed Rows' },
      { value: 'DATE', label: 'By Date' },
      { value: 'MODE', label: 'By Payment Mode' },
    ],
  };
  const groupByOptions = activeConfig ? GROUP_BY_OPTIONS[activeConfig.key] || null : null;

  useEffect(() => {
    setFilter('page', 1);
  }, [type, fromDate, toDate, vendorId, customerId, productId, mode, employee, vehicle, status, groupBy, setFilter]);

  useEffect(() => {
    if (!activeConfig) return;
    if (activeConfig.key === 'purchase') dispatch(fetchPurchasesThunk({ pageSize: 100 }));
    if (activeConfig.key === 'pickup' || activeConfig.key === 'transportation') dispatch(fetchPickupsThunk({ pageSize: 100 }));
    if (activeConfig.key === 'production') dispatch(fetchProductionBatchesThunk({ pageSize: 100 }));
    if (activeConfig.key === 'stock') {
      dispatch(fetchStockOverviewThunk({ pageSize: 100 }));
      dispatch(fetchProductsThunk({ pageSize: 100 }));
    }
    if (activeConfig.key === 'sales') dispatch(fetchSalesInvoicesThunk({ pageSize: 100 }));
    if (activeConfig.key === 'receipt') dispatch(fetchReceiptsThunk({ pageSize: 100 }));
    if (activeConfig.key === 'payment') dispatch(fetchPaymentsThunk({ pageSize: 100 }));
    if (activeConfig.key === 'expense') {
      dispatch(fetchExpensesThunk({ pageSize: 100 }));
      salesFinanceService.fetchExpensesByCategoryReport({ from: fromDate, to: toDate }).then((r) => setLiveExpByCat(Array.isArray(r) ? r : r?.items || [])).catch(() => {});
    }
    if (activeConfig.key === 'outstanding' || activeConfig.key === 'customer-ledger' || activeConfig.key === 'vendor-ledger') {
      salesFinanceService.fetchCustomerOutstandingReport({ pageSize: 100 }).then((r) => setLiveCustOutstanding(r?.report?.items || r?.report || [])).catch(() => {});
      salesFinanceService.fetchVendorOutstandingReport({ pageSize: 100 }).then((r) => setLiveVendOutstanding(r?.report?.items || r?.report || [])).catch(() => {});
    }
    if (activeConfig.key === 'profit-loss') {
      dispatch(fetchProfitAndLossThunk({ from: fromDate, to: toDate }));
    }
  }, [dispatch, activeConfig, fromDate, toDate]);

  const rawRows = useMemo(() => {
    if (!activeConfig) return [];
    switch (activeConfig.key) {
      case 'purchase':
        return purchases.map((p) => ({
          ...p,
          vendorName: vendorsMap[p.vendorId]?.name || p.vendorId,
          productId: p.lines?.[0]?.productId,
          productName: p.lines?.[0]?.productName || '—',
          weightKg: (p.lines || []).reduce((s, l) => s + (Number(l.weightKg) || 0), 0),
        }));
      case 'sales':
        return invoices.map((i) => ({
          ...i,
          customerName: customersMap[i.customerId]?.name || i.customerId,
          productId: i.lines?.[0]?.productId,
          productName: i.lines?.[0]?.productName || '—',
        }));
      case 'vendor-ledger':
        return liveVendOutstanding.length > 0
          ? liveVendOutstanding.map((v) => ({
              id: v.vendorId || v.partyId || v.id,
              vendorId: v.vendorId || v.partyId || v.id,
              code: v.vendorCode || v.code || '—',
              name: v.vendorName || v.name || '—',
              openingPaise: toPaise(v.openingBalance || 0),
              purchasedPaise: toPaise(v.totalPurchased || v.totalBilled || 0),
              paidPaise: toPaise(v.totalPaid || 0),
              balancePaise: toPaise(v.outstandingAmount ?? v.netOutstanding ?? v.balance ?? 0),
            }))
          : vendors.map((v) => ({
              id: v.id,
              vendorId: v.id,
              code: v.code,
              name: v.name,
              ...(vendorBal[v.id] || { openingPaise: 0, purchasedPaise: 0, paidPaise: 0, balancePaise: 0 }),
            }));
      case 'customer-ledger':
        return liveCustOutstanding.length > 0
          ? liveCustOutstanding.map((c) => ({
              id: c.customerId || c.partyId || c.id,
              customerId: c.customerId || c.partyId || c.id,
              code: c.customerCode || c.code || '—',
              name: c.customerName || c.name || '—',
              openingPaise: toPaise(c.openingBalance || 0),
              invoicedPaise: toPaise(c.totalInvoiced || 0),
              receivedPaise: toPaise(c.totalReceived || 0),
              balancePaise: toPaise(c.outstandingAmount ?? c.netOutstanding ?? c.balance ?? 0),
            }))
          : customers.map((c) => ({
              id: c.id,
              customerId: c.id,
              code: c.code,
              name: c.name,
              ...(customerBal[c.id] || { openingPaise: 0, invoicedPaise: 0, receivedPaise: 0, balancePaise: 0 }),
            }));
      case 'pickup':
      case 'transportation':
        return pickups.map((p) => ({ ...p, date: p.pickupDate }));
      case 'stock':
        return stockOverview.length > 0
          ? stockOverview.map((p) => ({
              id: p.productId,
              productId: p.productId,
              sku: p.productCode || '—',
              name: p.productName || '—',
              category: p.category?.name || '—',
              godown: Array.isArray(p.warehouses) && p.warehouses.length > 0
                ? p.warehouses.map((w) => w.warehouseName || w.warehouseCode).filter(Boolean).join(', ')
                : '—',
              qtyKg: Number(p.totalKg || 0),
              qtyQuintals: Number(p.quintals || 0),
              minStockKg: Number(p.minStockKg || 0),
              status: p.isLowStock ? 'Low Stock' : 'Healthy',
            }))
          : stockData.productStocks.map((p) => ({
              ...p,
              productId: p.id,
              minStockKg: Number(p.minStockKg || 0),
              status: p.isLowStock ? 'Low Stock' : 'Healthy',
            }));
      case 'production':
        return production;
      case 'payment':
        return payments.map((p) => ({
          ...p,
          partyName: p.partyType === 'customer' ? customersMap[p.partyId]?.name : vendorsMap[p.partyId]?.name || p.partyId,
        }));
      case 'receipt':
        return receipts.map((r) => ({
          ...r,
          customerName: customersMap[r.customerId]?.name || r.customerId,
          refStr: r.utr || r.rrn || r.transactionId || '—',
          reconStatus: r.reconciled ? 'Matched' : 'Not reconciled',
        }));
      case 'expense':
        return expenses.length > 0
          ? expenses
          : liveExpByCat.map((c, i) => ({
              id: c.categoryId || i,
              voucherNumber: c.categoryCode || 'CAT',
              date: toDate,
              category: c.categoryName || c.name,
              payeeName: `${c.count || 0} voucher(s)`,
              mode: '—',
              amountPaise: toPaise(c.totalAmount || 0),
            }));
      case 'outstanding':
        return (liveCustOutstanding.length > 0 || liveVendOutstanding.length > 0)
          ? [
              ...liveCustOutstanding.map((c) => ({
                id: `c-${c.customerId || c.id}`,
                partyType: 'Customer (Receivable)',
                partyName: c.customerName || c.name,
                balancePaise: toPaise(c.outstandingAmount ?? c.netOutstanding ?? c.balance ?? 0),
              })).filter((x) => x.balancePaise > 0),
              ...liveVendOutstanding.map((v) => ({
                id: `v-${v.vendorId || v.id}`,
                partyType: 'Vendor (Payable)',
                partyName: v.vendorName || v.name,
                balancePaise: toPaise(v.outstandingAmount ?? v.netOutstanding ?? v.balance ?? 0),
              })).filter((x) => x.balancePaise > 0),
            ]
          : [
              ...customers
                .map((c) => ({ id: `c-${c.id}`, partyType: 'Customer (Receivable)', partyName: c.name, balancePaise: customerBal[c.id]?.balancePaise || 0 }))
                .filter((x) => x.balancePaise > 0),
              ...vendors
                .map((v) => ({ id: `v-${v.id}`, partyType: 'Vendor (Payable)', partyName: v.name, balancePaise: vendorBal[v.id]?.balancePaise || 0 }))
                .filter((x) => x.balancePaise > 0),
            ];
      case 'bank-reconciliation':
        return bankStatements.flatMap((s) => (s.rows || []).map((r) => ({ ...r, statementFile: s.fileName || s.originalName })));
      case 'profit-loss': {
        const p = pnlLive?.primary || pnlLive;
        if (p?.summary) {
          return [
            { id: 'net-sales', group: 'Trading Revenue', name: 'Net Sales', amountPaise: rupeesStringToPaise(p.summary.netSales) },
            { id: 'cogs', group: 'Trading Cost', name: 'Cost of Goods Sold', amountPaise: rupeesStringToPaise(p.summary.cogs) },
            { id: 'gp', group: 'Gross Profit', name: 'Gross Profit', amountPaise: rupeesStringToPaise(p.summary.grossProfit) },
            { id: 'oi', group: 'Other Income', name: 'Other Income', amountPaise: rupeesStringToPaise(p.summary.otherIncome) },
            { id: 'ie', group: 'Indirect Expenses', name: 'Indirect Expenses', amountPaise: rupeesStringToPaise(p.summary.indirectExpenses) },
            { id: 'np', group: 'Summary', name: 'Net Profit / (Loss)', amountPaise: rupeesStringToPaise(p.summary.netProfit) },
          ];
        }
        return [
          ...fs.incomeRows.map((r) => ({ id: r.id, group: 'Income', name: r.name, amountPaise: r.closingCreditPaise - r.closingDebitPaise })),
          ...fs.expenseRows.map((r) => ({ id: r.id, group: 'Expense', name: r.name, amountPaise: r.closingDebitPaise - r.closingCreditPaise })),
          { id: 'net', group: 'Summary', name: fs.netProfitPaise >= 0 ? 'Net Profit' : 'Net Loss', amountPaise: fs.netProfitPaise },
        ];
      }
      default:
        return [];
    }
  }, [activeConfig, purchases, invoices, vendors, customers, vendorsMap, customersMap, vendorBal, customerBal, pickups, stockData, stockOverview, production, payments, receipts, expenses, bankStatements, fs, liveCustOutstanding, liveVendOutstanding, liveExpByCat, pnlLive, toDate]);

  const filteredRows = useMemo(() => {
    if (!activeConfig) return [];
    return rawRows.filter((r) => {
      if (activeConfig.filters.includes('dateRange') && r.date) {
        if (fromDate && r.date < fromDate) return false;
        if (toDate && r.date > toDate) return false;
      }
      if (vendorId !== 'ALL' && r.vendorId !== vendorId) return false;
      if (customerId !== 'ALL' && r.customerId !== customerId) return false;
      if (productId !== 'ALL' && r.productId !== productId) return false;
      if (mode !== 'ALL' && r.mode !== mode) return false;
      if (employee !== 'ALL' && r.pickupPerson !== employee) return false;
      if (vehicle && !(r.vehicleNumber || '').toLowerCase().includes(vehicle.toLowerCase())) return false;
      if (status !== 'ALL' && r.status !== status) return false;
      return true;
    });
  }, [activeConfig, rawRows, fromDate, toDate, vendorId, customerId, productId, mode, employee, vehicle, status]);

  if (!activeConfig) {
    return (
      <div>
        <PageHeader title="Reports Hub" subtitle="Real-time operational, inventory, and financial reports with CSV, Excel & PDF export" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleReports.map((rep) => (
            <Card key={rep.key} title={rep.title} subtitle={rep.description}>
              <Button size="sm" variant="outline" icon={LuChartBar} onClick={() => navigate(`/reports/${rep.key}`)}>
                Open Report
              </Button>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const columnsWithTotals = activeConfig.columns.map((c) =>
    c.sumKey
      ? { ...c, footer: (list) => formatINR(list.reduce((s, r) => s + (Number(r[c.sumKey]) || 0), 0)) }
      : c
  );

  const uniqueEmployees = [...new Set(pickups.map((p) => p.pickupPerson).filter(Boolean))];
  const uniqueStatuses = [...new Set(rawRows.map((r) => r.status).filter(Boolean))];

  const handleServerExport = async (format) => {
    if (!activeConfig) return;
    const keyMap = { 'profit-loss': 'profit-and-loss' };
    const reportKey = keyMap[activeConfig.key] || activeConfig.key;
    try {
      const res = await insightService.exportReport(reportKey, format, {
        from: fromDate,
        to: toDate,
        ...(vendorId !== 'ALL' ? { vendorId } : {}),
        ...(customerId !== 'ALL' ? { customerId } : {}),
        ...(productId !== 'ALL' ? { productId } : {}),
        ...(mode !== 'ALL' ? { paymentMode: mode } : {}),
        ...(status !== 'ALL' ? { status } : {}),
        ...(groupBy ? { groupBy } : {}),
      });
      if (res.async) {
        dispatch(pushToast({ type: 'info', title: 'Export Queued', message: `Export ${res.exportRecord?.id?.slice(0, 8) || ''} is processing in background.` }));
      } else {
        triggerBlobDownload(res.blob, res.filename);
        dispatch(pushToast({ type: 'success', title: 'Export Ready', message: res.filename }));
      }
    } catch (err) {
      dispatch(pushToast({ type: 'error', title: 'Export Failed', message: err?.message || 'Unable to export report.' }));
    }
  };

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title={activeConfig.title}
          subtitle={activeConfig.description}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/reports')}>
                All Reports
              </Button>
              {can('reports.export') && (
                <>
                  <Button variant="outline" size="sm" icon={LuDownload} onClick={() => handleServerExport('xlsx')}>
                    Excel
                  </Button>
                  <Button variant="outline" size="sm" icon={LuDownload} onClick={() => handleServerExport('csv')}>
                    CSV
                  </Button>
                  <Button variant="outline" size="sm" icon={LuDownload} onClick={() => handleServerExport('pdf')}>
                    Server PDF
                  </Button>
                </>
              )}
              <Button variant="secondary" size="sm" icon={LuPrinter} onClick={() => window.print()}>
                Print / PDF
              </Button>
            </div>
          }
        />

        <div className="rounded-lg border border-border bg-surface p-3 mb-4 flex flex-wrap items-end gap-3">
          {activeConfig.filters.includes('dateRange') && (
            <DateRangePicker label="Date Range" fromDate={fromDate} toDate={toDate} onFromChange={setFromDate} onToChange={setToDate} />
          )}
          {activeConfig.filters.includes('vendor') && (
            <Select label="Vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} options={[{ value: 'ALL', label: 'All Vendors' }, ...vendors.map((v) => ({ value: v.id, label: v.name }))]} />
          )}
          {activeConfig.filters.includes('customer') && (
            <Select label="Customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} options={[{ value: 'ALL', label: 'All Customers' }, ...customers.map((c) => ({ value: c.id, label: c.name }))]} />
          )}
          {activeConfig.filters.includes('product') && (
            <Select label="Product" value={productId} onChange={(e) => setProductId(e.target.value)} options={[{ value: 'ALL', label: 'All Products' }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
          )}
          {activeConfig.filters.includes('mode') && (
            <Select label="Payment Mode" value={mode} onChange={(e) => setMode(e.target.value)} options={[{ value: 'ALL', label: 'All Modes' }, ...PAYMENT_MODES.map((m) => ({ value: m, label: m }))]} />
          )}
          {activeConfig.filters.includes('employee') && (
            <Select label="Pickup Person" value={employee} onChange={(e) => setEmployee(e.target.value)} options={[{ value: 'ALL', label: 'All Staff' }, ...uniqueEmployees.map((e) => ({ value: e, label: e }))]} />
          )}
          {activeConfig.filters.includes('vehicle') && (
            <Input label="Vehicle #" value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="MH-35..." />
          )}
          {activeConfig.filters.includes('status') && (
            <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: 'ALL', label: 'All Statuses' }, ...uniqueStatuses.map((s) => ({ value: s, label: s }))]} />
          )}
          {groupByOptions && (
            <Select
              label="Group By (Export)"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
              options={groupByOptions}
            />
          )}
        </div>
      </div>

      <div className="hidden print:block border-b border-border pb-2 mb-3">
        <h1 className="text-lg font-bold text-main">{activeConfig.title}</h1>
        <p className="text-xs text-muted">{activeConfig.description}</p>
      </div>

      <DataTable
        columns={columnsWithTotals}
        data={filteredRows}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="records"
        scrollClassName="overflow-x-auto"
        showTotals={activeConfig.columns.some((c) => c.sumKey)}
        exportFileName={`mill-erp-${activeConfig.key}-report`}
      />
    </div>
  );
}
