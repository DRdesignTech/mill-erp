const Decimal = require('decimal.js');
const { z } = require('zod');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { formatMoney } = require('../../utils/money');
const { formatCalendarDate } = require('../../utils/dates');
const { getSettings } = require('../settings.service');
const booksService = require('../books/booksService');
const financialStatementsService = require('../accounting/financialStatementsService');
const gstReportService = require('../accounting/gstReportService');
const accountingReportService = require('../accounting/reportService');
const outstandingService = require('../finance/outstandingService');
const expenseService = require('../finance/expenseService');
const reconciliationService = require('../bank/reconciliationService');
const { validateDateRange } = require('./formatters');

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const baseFiltersSchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  customerId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  companyBankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  paymentMode: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  employeeId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  status: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  groupBy: z.preprocess(emptyToUndefined, z.string().trim().max(30).optional()),
  partyType: z.preprocess(emptyToUndefined, z.enum(['CUSTOMER', 'VENDOR']).optional()),
  reconciliation: z.preprocess(emptyToUndefined, z.enum(['ALL', 'RECONCILED', 'NOT_RECONCILED']).optional()),
  lowOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
}).strict();

function defaultRange(filters = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const [yr, mo] = today.split('-').map(Number);
  const fyStart = `${mo >= 4 ? yr : yr - 1}-04-01`;
  return {
    from: filters.from || fyStart,
    to: filters.to || today,
    asOn: filters.asOn || filters.to || today,
  };
}

function dateRangeFilter(from, to) {
  return { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T23:59:59.999Z`) };
}

function paginateRows(rows, paging = {}) {
  const page = Math.max(1, Number(paging.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(paging.pageSize) || 25));
  const slice = rows.slice((page - 1) * pageSize, page * pageSize);
  return {
    rows: slice,
    meta: { page, pageSize, total: rows.length },
  };
}

function sumDecimal(rows, key) {
  return formatMoney(rows.reduce((acc, r) => acc.plus(new Decimal(r[key] || 0)), new Decimal(0)));
}

const REPORT_DEFINITIONS = [
  // 1. Purchase Report
  {
    key: 'purchase',
    title: 'Purchase Report',
    description: 'Date-wise and vendor-wise purchases with charges, net payable, and status.',
    requiredPermission: 'reports.purchase.view',
    groupByOptions: ['NONE', 'DATE', 'MONTH', 'VENDOR', 'PRODUCT'],
    columns: [
      { key: 'purchaseDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'voucherNumber', label: 'Voucher #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'vendorName', label: 'Vendor', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'billNumber', label: 'Bill #', type: 'text', align: 'left', exportWidth: 16 },
      { key: 'subtotal', label: 'Subtotal', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'netPayable', label: 'Net Payable', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'paymentStatus', label: 'Payment', type: 'status', align: 'left', exportWidth: 12 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 14 },
    ],
    async run(filters, user, perms, paging) {
      const { from, to } = defaultRange(filters);
      const settings = await getSettings();
      validateDateRange(from, to, settings.reports?.maxRangeDays || 800);

      const where = { purchaseDate: dateRangeFilter(from, to) };
      if (filters.vendorId) where.vendorId = filters.vendorId;
      if (filters.status) where.status = filters.status;
      if (filters.employeeId) where.createdById = filters.employeeId;
      if (user.roleCode === 'PE' || (!perms.has('purchases.view.all') && user.roleCode !== 'OW' && user.roleCode !== 'AC')) {
        where.createdById = user.id;
      }

      const items = await prisma.purchase.findMany({
        where,
        include: { vendor: { select: { name: true } } },
        orderBy: { purchaseDate: 'desc' },
      });
      const rows = items.map((p) => ({
        id: p.id,
        purchaseDate: formatCalendarDate(p.purchaseDate),
        voucherNumber: p.voucherNumber || 'DRAFT',
        vendorName: p.vendor?.name || '-',
        billNumber: p.billNumber || '-',
        subtotal: formatMoney(p.subtotal),
        netPayable: formatMoney(p.netPayable),
        paymentStatus: p.paymentStatus,
        status: p.status,
      }));
      const groupBy = String(filters.groupBy || 'NONE').toUpperCase();
      if (groupBy !== 'NONE') {
        const grouped = new Map();
        for (const r of rows) {
          const key = groupBy === 'MONTH' ? r.purchaseDate.slice(0, 7) : groupBy === 'VENDOR' ? r.vendorName : r.purchaseDate;
          const curr = grouped.get(key) || { groupKey: key, count: 0, subtotal: new Decimal(0), netPayable: new Decimal(0) };
          curr.count += 1;
          curr.subtotal = curr.subtotal.plus(r.subtotal);
          curr.netPayable = curr.netPayable.plus(r.netPayable);
          grouped.set(key, curr);
        }
        const gRows = [...grouped.values()].map((g) => ({
          groupKey: g.groupKey,
          purchaseDate: groupBy === 'DATE' || groupBy === 'MONTH' ? g.groupKey : '-',
          voucherNumber: `${g.count} voucher(s)`,
          vendorName: groupBy === 'VENDOR' ? g.groupKey : '-',
          billNumber: '-',
          subtotal: formatMoney(g.subtotal),
          netPayable: formatMoney(g.netPayable),
          paymentStatus: '-',
          status: '-',
        }));
        const totals = { subtotal: sumDecimal(rows, 'subtotal'), netPayable: sumDecimal(rows, 'netPayable'), count: rows.length };
        return { ...paginateRows(gRows, paging), totals, appliedFilters: { ...filters, from, to, groupBy } };
      }
      const totals = {
        subtotal: sumDecimal(rows, 'subtotal'),
        netPayable: sumDecimal(rows, 'netPayable'),
        count: rows.length,
      };
      const paged = paginateRows(rows, paging);
      return { ...paged, totals, appliedFilters: { ...filters, from, to, groupBy: 'NONE' } };
    },
  },

  // 2. Sales Report
  {
    key: 'sales',
    title: 'Sales Report',
    description: 'Customer-wise and product-wise sales invoices with taxable value, GST, and balance.',
    requiredPermission: 'reports.sales.view',
    groupByOptions: ['NONE', 'CUSTOMER', 'DATE', 'MONTH'],
    columns: [
      { key: 'invoiceDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'invoiceNumber', label: 'Invoice #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'customerName', label: 'Customer', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'taxableTotal', label: 'Taxable', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'taxTotal', label: 'GST', type: 'money', align: 'right', exportWidth: 13 },
      { key: 'grandTotal', label: 'Grand Total', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'receivedAmount', label: 'Received', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 14 },
    ],
    async run(filters, user, perms, paging) {
      const { from, to } = defaultRange(filters);
      const settings = await getSettings();
      validateDateRange(from, to, settings.reports?.maxRangeDays || 800);

      const where = { invoiceDate: dateRangeFilter(from, to) };
      if (filters.customerId) where.customerId = filters.customerId;
      if (filters.status) where.status = filters.status;
      if (filters.employeeId) where.createdById = filters.employeeId;
      if (user.roleCode === 'SE' && !perms.has('sales.invoice.view.all')) {
        where.createdById = user.id;
      }

      const items = await prisma.salesInvoice.findMany({
        where,
        include: { customer: { select: { name: true } } },
        orderBy: { invoiceDate: 'desc' },
      });
      const rows = items.map((inv) => ({
        id: inv.id,
        invoiceDate: formatCalendarDate(inv.invoiceDate),
        invoiceNumber: inv.invoiceNumber || 'DRAFT',
        customerName: inv.customer?.name || '-',
        taxableTotal: formatMoney(inv.taxableTotal),
        taxTotal: formatMoney(new Decimal(inv.cgstTotal || 0).plus(inv.sgstTotal || 0).plus(inv.igstTotal || 0)),
        grandTotal: formatMoney(inv.grandTotal),
        receivedAmount: formatMoney(inv.receivedAmount),
        status: inv.status,
      }));
      const groupBy = String(filters.groupBy || 'NONE').toUpperCase();
      if (groupBy !== 'NONE') {
        const grouped = new Map();
        for (const r of rows) {
          const key = groupBy === 'MONTH' ? r.invoiceDate.slice(0, 7) : groupBy === 'CUSTOMER' ? r.customerName : r.invoiceDate;
          const curr = grouped.get(key) || {
            groupKey: key, count: 0, taxableTotal: new Decimal(0), taxTotal: new Decimal(0),
            grandTotal: new Decimal(0), receivedAmount: new Decimal(0),
          };
          curr.count += 1;
          curr.taxableTotal = curr.taxableTotal.plus(r.taxableTotal);
          curr.taxTotal = curr.taxTotal.plus(r.taxTotal);
          curr.grandTotal = curr.grandTotal.plus(r.grandTotal);
          curr.receivedAmount = curr.receivedAmount.plus(r.receivedAmount);
          grouped.set(key, curr);
        }
        const gRows = [...grouped.values()].map((g) => ({
          groupKey: g.groupKey,
          invoiceDate: groupBy === 'DATE' || groupBy === 'MONTH' ? g.groupKey : '-',
          invoiceNumber: `${g.count} invoice(s)`,
          customerName: groupBy === 'CUSTOMER' ? g.groupKey : '-',
          taxableTotal: formatMoney(g.taxableTotal),
          taxTotal: formatMoney(g.taxTotal),
          grandTotal: formatMoney(g.grandTotal),
          receivedAmount: formatMoney(g.receivedAmount),
          status: '-',
        }));
        const totals = {
          taxableTotal: sumDecimal(rows, 'taxableTotal'),
          taxTotal: sumDecimal(rows, 'taxTotal'),
          grandTotal: sumDecimal(rows, 'grandTotal'),
          receivedAmount: sumDecimal(rows, 'receivedAmount'),
          count: rows.length,
        };
        return { ...paginateRows(gRows, paging), totals, appliedFilters: { ...filters, from, to, groupBy } };
      }
      const totals = {
        taxableTotal: sumDecimal(rows, 'taxableTotal'),
        taxTotal: sumDecimal(rows, 'taxTotal'),
        grandTotal: sumDecimal(rows, 'grandTotal'),
        receivedAmount: sumDecimal(rows, 'receivedAmount'),
        count: rows.length,
      };
      const paged = paginateRows(rows, paging);
      return { ...paged, totals, appliedFilters: { ...filters, from, to, groupBy: 'NONE' } };
    },
  },

  // 3. Vendor Ledger
  {
    key: 'vendor-ledger',
    title: 'Vendor Ledger',
    description: 'Vendor party statement or summary balances across all vendors.',
    requiredPermission: 'reports.vendor_ledger.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'partyCode', label: 'Code', type: 'text', align: 'left', exportWidth: 14 },
      { key: 'partyName', label: 'Vendor', type: 'text', align: 'left', exportWidth: 26 },
      { key: 'openingBalance', label: 'Opening', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'outstanding', label: 'Balance', type: 'money', align: 'right', exportWidth: 15 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to, asOn } = defaultRange(filters);
      if (filters.vendorId) {
        const stmt = await accountingReportService.getPartyStatement({ partyId: filters.vendorId, from, to });
        return { rows: stmt.lines || [], totals: { closingBalance: stmt.closingBalance }, meta: { page: 1, pageSize: (stmt.lines || []).length, total: (stmt.lines || []).length }, appliedFilters: { ...filters, from, to } };
      }
      const res = await outstandingService.getVendorOutstandingReport({ asOfDate: asOn, pageSize: 200 });
      const rows = (res.items || []).map((v) => ({
        id: v.vendorId || v.id,
        partyCode: v.vendorCode || v.code || '-',
        partyName: v.vendorName || v.name || '-',
        openingBalance: formatMoney(v.openingBalance || 0),
        outstanding: formatMoney(v.outstandingAmount || v.totalOutstanding || 0),
      }));
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { outstanding: sumDecimal(rows, 'outstanding') }, appliedFilters: { ...filters, asOn } };
    },
  },

  // 4. Customer Ledger
  {
    key: 'customer-ledger',
    title: 'Customer Ledger',
    description: 'Customer party statement or summary balances across all customers.',
    requiredPermission: 'reports.customer_ledger.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'partyCode', label: 'Code', type: 'text', align: 'left', exportWidth: 14 },
      { key: 'partyName', label: 'Customer', type: 'text', align: 'left', exportWidth: 26 },
      { key: 'openingBalance', label: 'Opening', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'outstanding', label: 'Balance', type: 'money', align: 'right', exportWidth: 15 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to, asOn } = defaultRange(filters);
      if (filters.customerId) {
        const stmt = await accountingReportService.getPartyStatement({ partyId: filters.customerId, from, to });
        return { rows: stmt.lines || [], totals: { closingBalance: stmt.closingBalance }, meta: { page: 1, pageSize: (stmt.lines || []).length, total: (stmt.lines || []).length }, appliedFilters: { ...filters, from, to } };
      }
      const res = await outstandingService.getCustomerOutstandingReport({ asOfDate: asOn, pageSize: 200 });
      const rows = (res.items || []).map((c) => ({
        id: c.customerId || c.id,
        partyCode: c.customerCode || c.code || '-',
        partyName: c.customerName || c.name || '-',
        openingBalance: formatMoney(c.openingBalance || 0),
        outstanding: formatMoney(c.outstandingAmount || c.totalOutstanding || 0),
      }));
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { outstanding: sumDecimal(rows, 'outstanding') }, appliedFilters: { ...filters, asOn } };
    },
  },

  // 5. Pickup Report
  {
    key: 'pickup',
    title: 'Pickup Report',
    description: 'Field pickups with ordered vs received weight, variance flags, and status.',
    requiredPermission: 'reports.pickup.view',
    groupByOptions: ['NONE', 'PERSON', 'VEHICLE', 'VENDOR', 'DATE'],
    columns: [
      { key: 'scheduledDate', label: 'Scheduled', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'pickupNumber', label: 'Pickup #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'vendorName', label: 'Vendor', type: 'text', align: 'left', exportWidth: 22 },
      { key: 'vehicleNumber', label: 'Vehicle', type: 'text', align: 'left', exportWidth: 16 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 14 },
    ],
    async run(filters, user, perms, paging) {
      const { from, to } = defaultRange(filters);
      const where = { scheduledDate: dateRangeFilter(from, to) };
      if (filters.vendorId) where.vendorId = filters.vendorId;
      if (filters.status) where.status = filters.status;
      if (filters.vehicleNumber) where.vehicleNumber = { contains: filters.vehicleNumber, mode: 'insensitive' };
      if (user.roleCode === 'PE' && !perms.has('pickups.view.all')) where.createdById = user.id;

      const items = await prisma.pickup.findMany({
        where,
        include: { vendor: { select: { name: true } } },
        orderBy: { scheduledDate: 'desc' },
      });
      const rows = items.map((p) => ({
        id: p.id,
        scheduledDate: p.scheduledDate ? formatCalendarDate(p.scheduledDate) : '-',
        pickupNumber: p.pickupNumber,
        vendorName: p.vendor?.name || '-',
        vehicleNumber: p.vehicleNumber || '-',
        status: p.status,
      }));
      const groupBy = String(filters.groupBy || 'NONE').toUpperCase();
      if (groupBy !== 'NONE') {
        const grouped = new Map();
        for (const r of rows) {
          const key = groupBy === 'VEHICLE' ? r.vehicleNumber : groupBy === 'VENDOR' ? r.vendorName : r.scheduledDate;
          const curr = grouped.get(key) || { key, count: 0 };
          curr.count += 1;
          grouped.set(key, curr);
        }
        const gRows = [...grouped.values()].map((g) => ({
          scheduledDate: groupBy === 'DATE' ? g.key : '-',
          pickupNumber: `${g.count} pickup(s)`,
          vendorName: groupBy === 'VENDOR' ? g.key : '-',
          vehicleNumber: groupBy === 'VEHICLE' ? g.key : '-',
          status: '-',
        }));
        return { ...paginateRows(gRows, paging), totals: { count: rows.length }, appliedFilters: { ...filters, from, to, groupBy } };
      }
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { count: rows.length }, appliedFilters: { ...filters, from, to, groupBy: 'NONE' } };
    },
  },

  // 6. Transportation Report
  {
    key: 'transportation',
    title: 'Transportation Report',
    description: 'Vehicle-wise trips and pickup transport summary.',
    requiredPermission: 'reports.transportation.view',
    groupByOptions: ['VEHICLE'],
    columns: [
      { key: 'vehicleNumber', label: 'Vehicle #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'trips', label: 'Trips', type: 'quantity', align: 'right', exportWidth: 10 },
      { key: 'delivered', label: 'Delivered', type: 'quantity', align: 'right', exportWidth: 12 },
      { key: 'cancelled', label: 'Cancelled', type: 'quantity', align: 'right', exportWidth: 12 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const where = { scheduledDate: dateRangeFilter(from, to) };
      if (filters.vehicleNumber) where.vehicleNumber = { contains: filters.vehicleNumber, mode: 'insensitive' };
      const items = await prisma.pickup.findMany({
        where,
        select: { vehicleNumber: true, status: true },
      });
      const map = new Map();
      for (const p of items) {
        const key = (p.vehicleNumber || 'UNASSIGNED').toUpperCase();
        const curr = map.get(key) || { vehicleNumber: key, trips: 0, delivered: 0, cancelled: 0 };
        curr.trips += 1;
        if (p.status === 'DELIVERED') curr.delivered += 1;
        if (p.status === 'CANCELLED') curr.cancelled += 1;
        map.set(key, curr);
      }
      const rows = [...map.values()];
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { trips: rows.reduce((s, r) => s + r.trips, 0) }, appliedFilters: { ...filters, from, to } };
    },
  },

  // 7. Stock Report
  {
    key: 'stock',
    title: 'Stock Report',
    description: 'Product and godown-wise available stock balances with low-stock indicator.',
    requiredPermission: 'reports.stock.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'productCode', label: 'SKU', type: 'text', align: 'left', exportWidth: 14 },
      { key: 'productName', label: 'Product', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'warehouseName', label: 'Godown', type: 'text', align: 'left', exportWidth: 20 },
      { key: 'quantityKg', label: 'Stock (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'minStockKg', label: 'Min (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'isLow', label: 'Low Stock', type: 'status', align: 'left', exportWidth: 12 },
    ],
    async run(filters, _user, _perms, paging) {
      const where = {};
      if (filters.productId) where.productId = filters.productId;
      if (filters.warehouseId) where.warehouseId = filters.warehouseId;
      const balances = await prisma.stockBalance.findMany({
        where,
        include: {
          product: { select: { code: true, name: true, minStock: true } },
          warehouse: { select: { name: true } },
        },
        orderBy: [{ warehouse: { name: 'asc' } }, { product: { name: 'asc' } }],
      });
      let rows = balances.map((b) => {
        const qty = new Decimal(b.quantityKg || 0);
        const min = new Decimal(b.product?.minStock || 0);
        return {
          id: `${b.warehouseId}-${b.productId}`,
          productCode: b.product?.code || '-',
          productName: b.product?.name || '-',
          warehouseName: b.warehouse?.name || '-',
          quantityKg: qty.toFixed(3),
          minStockKg: min.toFixed(3),
          isLow: qty.lt(min) ? 'LOW' : 'OK',
        };
      });
      if (String(filters.lowOnly) === 'true') rows = rows.filter((r) => r.isLow === 'LOW');
      const totalKg = rows.reduce((s, r) => s.plus(new Decimal(r.quantityKg || 0)), new Decimal(0)).toFixed(3);
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { quantityKg: totalKg, count: rows.length }, appliedFilters: filters };
    },
  },

  // 8. Production Report (live milling batches, or disabled if modules.production.enabled is false)
  {
    key: 'production',
    title: 'Production Report',
    description: 'Raw material input vs finished goods output, by-products, wastage, and milling yield.',
    requiredPermission: 'reports.production.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'batchDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'batchNumber', label: 'Batch #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'rawProductName', label: 'Raw Material', type: 'text', align: 'left', exportWidth: 22 },
      { key: 'rawInputKg', label: 'Input (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'finishedProductName', label: 'Finished Goods', type: 'text', align: 'left', exportWidth: 22 },
      { key: 'finishedOutputKg', label: 'Output (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'wastageKg', label: 'Wastage (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'yieldPercent', label: 'Yield %', type: 'quantity', align: 'right', exportWidth: 10 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 12 },
    ],
    async isHidden() {
      const settings = await getSettings();
      return !settings.modules?.production?.enabled;
    },
    async run(filters, _user, _perms, paging) {
      const settings = await getSettings();
      if (!settings.modules?.production?.enabled) {
        throw new AppError(
          'REPORT_NOT_AVAILABLE',
          'Production tracking is currently disabled in settings.'
        );
      }
      const { from, to } = defaultRange(filters);
      const productionService = require('../inventory/productionService');
      const res = await productionService.listProductionBatches({
        from,
        to,
        warehouseId: filters.warehouseId,
        status: filters.status,
        page: paging.page || 1,
        pageSize: paging.pageSize || 50,
      });
      const rows = res.items || [];
      const totalIn = rows.reduce((s, r) => s.plus(new Decimal(r.rawInputKg || 0)), new Decimal(0));
      const totalOut = rows.reduce((s, r) => s.plus(new Decimal(r.finishedOutputKg || 0)), new Decimal(0));
      const totalWaste = rows.reduce((s, r) => s.plus(new Decimal(r.wastageKg || 0)), new Decimal(0));
      return {
        rows,
        meta: res.meta,
        totals: {
          rawInputKg: totalIn.toFixed(3),
          finishedOutputKg: totalOut.toFixed(3),
          wastageKg: totalWaste.toFixed(3),
          yieldPercent: totalIn.gt(0) ? totalOut.div(totalIn).mul(100).toFixed(2) : '0.00',
        },
        appliedFilters: { ...filters, from, to },
      };
    },
  },

  // 9. Payment Report
  {
    key: 'payment',
    title: 'Payment Report',
    description: 'All outgoing vendor payments and customer refunds with mode and UTR/RRN references.',
    requiredPermission: 'reports.payment.view',
    groupByOptions: ['NONE', 'DATE', 'MODE'],
    columns: [
      { key: 'paymentDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'paymentNumber', label: 'Payment #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'partyName', label: 'Payee', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'paymentMode', label: 'Mode', type: 'text', align: 'left', exportWidth: 12 },
      { key: 'utr', label: 'UTR / Ref', type: 'text', align: 'left', exportWidth: 20 },
      { key: 'amount', label: 'Amount', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'reconciliationStatus', label: 'Reconciled', type: 'status', align: 'left', exportWidth: 14 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 12 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const where = { paymentDate: dateRangeFilter(from, to) };
      if (filters.paymentMode) where.paymentMode = filters.paymentMode;
      if (filters.status) where.status = filters.status;
      if (filters.partyId) where.partyId = filters.partyId;
      if (filters.reconciliation && filters.reconciliation !== 'ALL') {
        where.reconciliationStatus = filters.reconciliation;
      }
      const items = await prisma.payment.findMany({
        where,
        include: { party: { select: { name: true } } },
        orderBy: { paymentDate: 'desc' },
      });
      const rows = items.map((p) => ({
        id: p.id,
        paymentDate: formatCalendarDate(p.paymentDate),
        paymentNumber: p.paymentNumber || 'DRAFT',
        partyName: p.party?.name || '-',
        paymentMode: p.paymentMode,
        utr: p.utr || p.rrn || p.transactionId || '-',
        amount: formatMoney(p.amount),
        reconciliationStatus: p.reconciliationStatus,
        status: p.status,
      }));
      const groupBy = String(filters.groupBy || 'NONE').toUpperCase();
      if (groupBy !== 'NONE') {
        const grouped = new Map();
        for (const r of rows) {
          const key = groupBy === 'MODE' ? r.paymentMode : r.paymentDate;
          const curr = grouped.get(key) || { key, count: 0, amount: new Decimal(0) };
          curr.count += 1;
          curr.amount = curr.amount.plus(r.amount);
          grouped.set(key, curr);
        }
        const gRows = [...grouped.values()].map((g) => ({
          paymentDate: groupBy === 'DATE' ? g.key : '-',
          paymentNumber: `${g.count} payment(s)`,
          partyName: '-',
          paymentMode: groupBy === 'MODE' ? g.key : '-',
          utr: '-',
          amount: formatMoney(g.amount),
          reconciliationStatus: '-',
          status: '-',
        }));
        return { ...paginateRows(gRows, paging), totals: { amount: sumDecimal(rows, 'amount'), count: rows.length }, appliedFilters: { ...filters, from, to, groupBy } };
      }
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { amount: sumDecimal(rows, 'amount'), count: rows.length }, appliedFilters: { ...filters, from, to, groupBy: 'NONE' } };
    },
  },

  // 10. Receipt Report
  {
    key: 'receipt',
    title: 'Receipt Report',
    description: 'All incoming customer receipts with references, allocated and unallocated amounts.',
    requiredPermission: 'reports.receipt.view',
    groupByOptions: ['NONE', 'DATE', 'MODE'],
    columns: [
      { key: 'receiptDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'receiptNumber', label: 'Receipt #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'customerName', label: 'Customer', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'paymentMode', label: 'Mode', type: 'text', align: 'left', exportWidth: 12 },
      { key: 'utr', label: 'UTR / RRN', type: 'text', align: 'left', exportWidth: 20 },
      { key: 'receivedAmount', label: 'Received', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'allocatedAmount', label: 'Allocated', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'reconciliationStatus', label: 'Reconciled', type: 'status', align: 'left', exportWidth: 14 },
      { key: 'status', label: 'Status', type: 'status', align: 'left', exportWidth: 12 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const where = { receiptDate: dateRangeFilter(from, to) };
      if (filters.paymentMode) where.paymentMode = filters.paymentMode;
      if (filters.status) where.status = filters.status;
      if (filters.customerId) where.customerId = filters.customerId;
      if (filters.reconciliation && filters.reconciliation !== 'ALL') {
        where.reconciliationStatus = filters.reconciliation;
      }
      const items = await prisma.receipt.findMany({
        where,
        include: { customer: { select: { name: true } } },
        orderBy: { receiptDate: 'desc' },
      });
      const rows = items.map((r) => ({
        id: r.id,
        receiptDate: formatCalendarDate(r.receiptDate),
        receiptNumber: r.receiptNumber || 'DRAFT',
        customerName: r.customer?.name || '-',
        paymentMode: r.paymentMode,
        utr: r.utr || r.rrn || r.transactionId || '-',
        receivedAmount: formatMoney(r.receivedAmount),
        allocatedAmount: formatMoney(r.allocatedAmount),
        reconciliationStatus: r.reconciliationStatus,
        status: r.status,
      }));
      const groupBy = String(filters.groupBy || 'NONE').toUpperCase();
      if (groupBy !== 'NONE') {
        const grouped = new Map();
        for (const r of rows) {
          const key = groupBy === 'MODE' ? r.paymentMode : r.receiptDate;
          const curr = grouped.get(key) || { key, count: 0, receivedAmount: new Decimal(0), allocatedAmount: new Decimal(0) };
          curr.count += 1;
          curr.receivedAmount = curr.receivedAmount.plus(r.receivedAmount);
          curr.allocatedAmount = curr.allocatedAmount.plus(r.allocatedAmount);
          grouped.set(key, curr);
        }
        const gRows = [...grouped.values()].map((g) => ({
          receiptDate: groupBy === 'DATE' ? g.key : '-',
          receiptNumber: `${g.count} receipt(s)`,
          customerName: '-',
          paymentMode: groupBy === 'MODE' ? g.key : '-',
          utr: '-',
          receivedAmount: formatMoney(g.receivedAmount),
          allocatedAmount: formatMoney(g.allocatedAmount),
          reconciliationStatus: '-',
          status: '-',
        }));
        return {
          ...paginateRows(gRows, paging),
          totals: { receivedAmount: sumDecimal(rows, 'receivedAmount'), allocatedAmount: sumDecimal(rows, 'allocatedAmount'), count: rows.length },
          appliedFilters: { ...filters, from, to, groupBy },
        };
      }
      const paged = paginateRows(rows, paging);
      return {
        ...paged,
        totals: { receivedAmount: sumDecimal(rows, 'receivedAmount'), allocatedAmount: sumDecimal(rows, 'allocatedAmount'), count: rows.length },
        appliedFilters: { ...filters, from, to, groupBy: 'NONE' },
      };
    },
  },

  // 11. Expense Report
  {
    key: 'expense',
    title: 'Expense Report',
    description: 'Category-wise operational expenses reusing the M6 expense report query.',
    requiredPermission: 'reports.expense.view',
    groupByOptions: ['CATEGORY'],
    columns: [
      { key: 'categoryName', label: 'Category', type: 'text', align: 'left', exportWidth: 26 },
      { key: 'count', label: 'Entries', type: 'quantity', align: 'right', exportWidth: 12 },
      { key: 'totalAmount', label: 'Total Amount', type: 'money', align: 'right', exportWidth: 16 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const data = await expenseService.getExpensesByCategoryReport({ from, to });
      const rows = (data.categories || data.items || data || []).map((c) => ({
        categoryName: c.categoryName || c.name || '-',
        count: c.count || 0,
        totalAmount: formatMoney(c.totalAmount || c.amount || 0),
      }));
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { totalAmount: sumDecimal(rows, 'totalAmount') }, appliedFilters: { ...filters, from, to } };
    },
  },

  // 12. Outstanding Report
  {
    key: 'outstanding',
    title: 'Outstanding Report',
    description: 'Pending customer receivables and vendor payables as on date with ageing.',
    requiredPermission: 'reports.outstanding.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'partyCode', label: 'Code', type: 'text', align: 'left', exportWidth: 14 },
      { key: 'partyName', label: 'Party', type: 'text', align: 'left', exportWidth: 26 },
      { key: 'outstanding', label: 'Outstanding', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'overdue', label: 'Overdue', type: 'money', align: 'right', exportWidth: 15 },
    ],
    async run(filters, _user, _perms, paging) {
      const { asOn } = defaultRange(filters);
      const isVendor = filters.partyType === 'VENDOR';
      const res = isVendor
        ? await outstandingService.getVendorOutstandingReport({ asOfDate: asOn, pageSize: 200 })
        : await outstandingService.getCustomerOutstandingReport({ asOfDate: asOn, pageSize: 200 });
      const rows = (res.items || []).map((p) => ({
        id: p.customerId || p.vendorId || p.id,
        partyCode: p.customerCode || p.vendorCode || p.code || '-',
        partyName: p.customerName || p.vendorName || p.name || '-',
        outstanding: formatMoney(p.outstandingAmount || p.totalOutstanding || 0),
        overdue: formatMoney(p.overdueAmount || 0),
      }));
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { outstanding: sumDecimal(rows, 'outstanding'), overdue: sumDecimal(rows, 'overdue') }, appliedFilters: { ...filters, partyType: isVendor ? 'VENDOR' : 'CUSTOMER', asOn } };
    },
  },

  // 13. Bank Reconciliation
  {
    key: 'bank-reconciliation',
    title: 'Bank Reconciliation Report',
    description: 'Reconciliation summary and matched/unmatched status per company bank account.',
    requiredPermission: 'reports.bank_reconciliation.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'label', label: 'Bank Account', type: 'text', align: 'left', exportWidth: 26 },
      { key: 'bookBalance', label: 'Book Balance', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'bankBalance', label: 'Bank Balance', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'unmatchedRows', label: 'Unmatched Rows', type: 'quantity', align: 'right', exportWidth: 14 },
    ],
    async run(filters, _user, _perms, paging) {
      const { asOn } = defaultRange(filters);
      const summary = await reconciliationService.getReconciliationSummary({ asOn });
      const rows = (summary.accounts || []).map((a) => ({
        id: a.companyBankAccountId || a.id,
        label: a.label || a.bankName || '-',
        bookBalance: formatMoney(a.bookBalance || 0),
        bankBalance: formatMoney(a.statementBalance || a.bankBalance || 0),
        unmatchedRows: a.unmatchedBankCount || a.unmatchedRows || 0,
      }));
      const paged = paginateRows(rows, paging);
      return { ...paged, totals: { count: rows.length }, appliedFilters: { ...filters, asOn } };
    },
  },

  // 14. Profit and Loss
  {
    key: 'profit-and-loss',
    title: 'Profit and Loss',
    description: 'M7 Profit & Loss statement for the selected period.',
    requiredPermission: 'reports.profit_and_loss.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'section', label: 'Section', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'accountCode', label: 'Code', type: 'text', align: 'left', exportWidth: 12 },
      { key: 'accountName', label: 'Account', type: 'text', align: 'left', exportWidth: 30 },
      { key: 'amount', label: 'Amount', type: 'money', align: 'right', exportWidth: 16 },
    ],
    async run(filters) {
      const { from, to } = defaultRange(filters);
      const pl = await financialStatementsService.getProfitAndLoss({ from, to });
      const rows = [];
      for (const item of pl.income?.lines || []) rows.push({ section: 'INCOME', accountCode: item.code || '-', accountName: item.name || '-', amount: formatMoney(item.amount || 0) });
      for (const item of pl.expenses?.lines || []) rows.push({ section: 'EXPENSE', accountCode: item.code || '-', accountName: item.name || '-', amount: formatMoney(item.amount || 0) });
      return { rows, meta: { page: 1, pageSize: rows.length || 25, total: rows.length }, totals: { netProfit: pl.netProfit || '0.00' }, appliedFilters: { ...filters, from, to } };
    },
  },

  // M7 Books & Statements registered for unified export
  {
    key: 'day-book',
    title: 'Day Book',
    description: 'Chronological list of all posted journal entries.',
    requiredPermission: 'books.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'entryDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'voucherNumber', label: 'Voucher #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'voucherType', label: 'Type', type: 'text', align: 'left', exportWidth: 16 },
      { key: 'narration', label: 'Narration', type: 'text', align: 'left', exportWidth: 32 },
      { key: 'totalDebit', label: 'Amount', type: 'money', align: 'right', exportWidth: 15 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const data = await booksService.getDayBook({ from, to, page: paging.page || 1, pageSize: paging.pageSize || 50 });
      return { rows: data.items || [], meta: data.meta, totals: data.totals || {}, appliedFilters: { ...filters, from, to } };
    },
  },
  {
    key: 'trial-balance',
    title: 'Trial Balance',
    description: 'Account-wise debit and credit balances as on date.',
    requiredPermission: 'books.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'code', label: 'Code', type: 'text', align: 'left', exportWidth: 12 },
      { key: 'name', label: 'Account', type: 'text', align: 'left', exportWidth: 30 },
      { key: 'debit', label: 'Debit', type: 'money', align: 'right', exportWidth: 16 },
      { key: 'credit', label: 'Credit', type: 'money', align: 'right', exportWidth: 16 },
    ],
    async run(filters) {
      const { from, to } = defaultRange(filters);
      const tb = await accountingReportService.getTrialBalance({ from, to });
      return { rows: tb.rows || tb.accounts || [], meta: { page: 1, pageSize: 200, total: (tb.rows || tb.accounts || []).length }, totals: tb.totals || {}, appliedFilters: { ...filters, from, to } };
    },
  },
  {
    key: 'balance-sheet',
    title: 'Balance Sheet',
    description: 'Assets, liabilities, and equity statement as on date.',
    requiredPermission: 'financials.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'section', label: 'Section', type: 'text', align: 'left', exportWidth: 16 },
      { key: 'name', label: 'Account / Group', type: 'text', align: 'left', exportWidth: 30 },
      { key: 'amount', label: 'Amount', type: 'money', align: 'right', exportWidth: 16 },
    ],
    async run(filters) {
      const { asOn } = defaultRange(filters);
      const bs = await financialStatementsService.getBalanceSheet({ asOn });
      const rows = [];
      for (const a of bs.assets?.lines || []) rows.push({ section: 'ASSET', name: a.name || '-', amount: formatMoney(a.amount || 0) });
      for (const l of bs.liabilities?.lines || []) rows.push({ section: 'LIABILITY', name: l.name || '-', amount: formatMoney(l.amount || 0) });
      for (const e of bs.equity?.lines || []) rows.push({ section: 'EQUITY', name: e.name || '-', amount: formatMoney(e.amount || 0) });
      return { rows, meta: { page: 1, pageSize: rows.length || 25, total: rows.length }, totals: { isBalanced: bs.isBalanced }, appliedFilters: { ...filters, asOn } };
    },
  },
  {
    key: 'gst-sales-register',
    title: 'GST Sales Register',
    description: 'B2B/B2C sales invoices with CGST, SGST, and IGST.',
    requiredPermission: 'gst.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'invoiceDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'invoiceNumber', label: 'Invoice #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'customerName', label: 'Customer', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'taxableValue', label: 'Taxable', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'totalTax', label: 'GST', type: 'money', align: 'right', exportWidth: 14 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const data = await gstReportService.getSalesRegister({ from, to, page: paging.page || 1, pageSize: paging.pageSize || 50 });
      return { rows: data.items || [], meta: data.meta, totals: data.totals || {}, appliedFilters: { ...filters, from, to } };
    },
  },
  {
    key: 'gst-purchase-register',
    title: 'GST Purchase Register',
    description: 'Purchase bills with input GST breakdown.',
    requiredPermission: 'gst.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'purchaseDate', label: 'Date', type: 'date', align: 'left', exportWidth: 14 },
      { key: 'voucherNumber', label: 'Voucher #', type: 'text', align: 'left', exportWidth: 18 },
      { key: 'vendorName', label: 'Vendor', type: 'text', align: 'left', exportWidth: 24 },
      { key: 'taxableValue', label: 'Taxable', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'totalTax', label: 'GST', type: 'money', align: 'right', exportWidth: 14 },
    ],
    async run(filters, _user, _perms, paging) {
      const { from, to } = defaultRange(filters);
      const data = await gstReportService.getPurchaseRegister({ from, to, page: paging.page || 1, pageSize: paging.pageSize || 50 });
      return { rows: data.items || [], meta: data.meta, totals: data.totals || {}, appliedFilters: { ...filters, from, to } };
    },
  },
  {
    key: 'gst-hsn-summary',
    title: 'GST HSN Summary',
    description: 'HSN-wise quantity, taxable value, and GST summary.',
    requiredPermission: 'gst.view',
    groupByOptions: ['NONE'],
    columns: [
      { key: 'hsnCode', label: 'HSN', type: 'text', align: 'left', exportWidth: 14 },
      { key: 'totalQuantityKg', label: 'Qty (KG)', type: 'quantity', align: 'right', exportWidth: 14 },
      { key: 'taxableValue', label: 'Taxable', type: 'money', align: 'right', exportWidth: 15 },
      { key: 'totalTax', label: 'GST', type: 'money', align: 'right', exportWidth: 14 },
    ],
    async run(filters) {
      const { from, to } = defaultRange(filters);
      const data = await gstReportService.getHsnSummary({ from, to });
      const rows = data.rows || data.items || [];
      return { rows, meta: { page: 1, pageSize: rows.length || 25, total: rows.length }, totals: data.totals || {}, appliedFilters: { ...filters, from, to } };
    },
  },
];

const REPORTS_BY_KEY = new Map(REPORT_DEFINITIONS.map((r) => [r.key, r]));

async function listAvailableReports(user, perms) {
  const isOwner = user.roleCode === 'OW';
  const out = [];
  for (const def of REPORT_DEFINITIONS) {
    if (typeof def.isHidden === 'function' && (await def.isHidden())) continue;
    if (!isOwner && def.requiredPermission && !perms.has(def.requiredPermission)) continue;
    out.push({
      key: def.key,
      title: def.title,
      description: def.description,
      requiredPermission: def.requiredPermission,
      groupByOptions: def.groupByOptions || ['NONE'],
      columns: def.columns,
    });
  }
  return out;
}

function getReportDefinition(key) {
  const def = REPORTS_BY_KEY.get(key);
  if (!def) throw new AppError('NOT_FOUND', `Unknown report "${key}"`);
  return def;
}

module.exports = {
  baseFiltersSchema,
  REPORT_DEFINITIONS,
  listAvailableReports,
  getReportDefinition,
};
