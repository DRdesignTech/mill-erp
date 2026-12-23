const Decimal = require('decimal.js');
const { prisma } = require('../../lib/prisma');
const { formatMoney } = require('../../utils/money');
const { getSettings } = require('../settings.service');

function toDateOnlyStr(dateVal, timeZone = 'Asia/Kolkata') {
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

async function resolvePeriodBounds(query = {}) {
  const settings = await getSettings();
  const tz = settings.app?.timezone || 'Asia/Kolkata';
  const todayStr = toDateOnlyStr(new Date(), tz);
  const [yr, mo] = todayStr.split('-').map(Number);
  const fyStartYear = mo >= 4 ? yr : yr - 1;
  const defaultFrom = `${fyStartYear}-04-01`;

  const from = query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : defaultFrom;
  const to = query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : todayStr;
  const asOn = query.asOn && /^\d{4}-\d{2}-\d{2}$/.test(query.asOn) ? query.asOn : todayStr;
  return { from, to, asOn, todayStr, tz, fyStartYear };
}

function dateGteLte(from, to) {
  return { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T23:59:59.999Z`) };
}

function fmtQty(v) {
  return new Decimal(v || 0).toFixed(3);
}

/**
 * Single source of truth for dashboard & report metrics.
 * Uses SQL aggregates + Decimal.js (never JS floating point for money).
 */
async function getTotalPurchases({ from, to, ownerUserId = null }) {
  const wherePur = { status: 'APPROVED', purchaseDate: dateGteLte(from, to) };
  const whereRet = { status: 'APPROVED', returnDate: dateGteLte(from, to) };
  const whereDn = { noteType: 'PURCHASE_DEBIT', status: 'APPROVED', noteDate: dateGteLte(from, to) };
  if (ownerUserId) {
    wherePur.createdById = ownerUserId;
    whereRet.createdById = ownerUserId;
    whereDn.createdById = ownerUserId;
  }

  const [purAgg, retAgg, dnAgg] = await Promise.all([
    prisma.purchase.aggregate({ where: wherePur, _sum: { netPayable: true }, _count: { _all: true } }),
    prisma.purchaseReturn.aggregate({ where: whereRet, _sum: { netAmount: true } }),
    prisma.adjustmentNote.aggregate({ where: whereDn, _sum: { totalAmount: true } }),
  ]);

  const gross = new Decimal(purAgg._sum.netPayable || 0);
  const returns = new Decimal(retAgg._sum.netAmount || 0);
  const debitNotes = new Decimal(dnAgg._sum.totalAmount || 0);
  const net = gross.minus(returns).minus(debitNotes);

  return {
    value: formatMoney(net),
    grossAmount: formatMoney(gross),
    returnsAmount: formatMoney(returns),
    debitNotesAmount: formatMoney(debitNotes),
    count: purAgg._count._all,
    unit: 'INR',
    definition: 'Approved purchases (net payable) minus approved purchase returns and purchase debit notes in period.',
    drilldown: { reportKey: 'purchase', filters: { from, to } },
  };
}

async function getTotalSales({ from, to, ownerUserId = null }) {
  const whereInv = { status: 'APPROVED', invoiceDate: dateGteLte(from, to) };
  const whereRet = { status: 'APPROVED', returnDate: dateGteLte(from, to) };
  const whereCn = { noteType: 'SALES_CREDIT', status: 'APPROVED', noteDate: dateGteLte(from, to) };
  if (ownerUserId) {
    whereInv.createdById = ownerUserId;
    whereRet.createdById = ownerUserId;
    whereCn.createdById = ownerUserId;
  }

  const [invAgg, retAgg, cnAgg] = await Promise.all([
    prisma.salesInvoice.aggregate({
      where: whereInv,
      _sum: { grandTotal: true, taxableTotal: true, receivedAmount: true },
      _count: { _all: true },
    }),
    prisma.salesReturn.aggregate({ where: whereRet, _sum: { totalAmount: true } }),
    prisma.adjustmentNote.aggregate({ where: whereCn, _sum: { totalAmount: true } }),
  ]);

  const gross = new Decimal(invAgg._sum.grandTotal || 0);
  const taxable = new Decimal(invAgg._sum.taxableTotal || 0);
  const received = new Decimal(invAgg._sum.receivedAmount || 0);
  const unpaid = Decimal.max(0, gross.minus(received));
  const returns = new Decimal(retAgg._sum.totalAmount || 0);
  const creditNotes = new Decimal(cnAgg._sum.totalAmount || 0);
  const net = gross.minus(returns).minus(creditNotes);

  return {
    value: formatMoney(net),
    taxableValue: formatMoney(taxable),
    receivedAmount: formatMoney(received),
    unpaidAmount: formatMoney(unpaid),
    grossAmount: formatMoney(gross),
    returnsAmount: formatMoney(returns),
    creditNotesAmount: formatMoney(creditNotes),
    count: invAgg._count._all,
    unit: 'INR',
    definition: 'Approved sales invoices minus returns and credit notes. receivedAmount reflects cash-basis income actually collected.',
    drilldown: { reportKey: 'sales', filters: { from, to } },
  };
}

async function getCustomerOutstanding({ asOn, ownerUserId = null }) {
  const where = { status: 'APPROVED', invoiceDate: { lte: new Date(`${asOn}T23:59:59.999Z`) } };
  if (ownerUserId) where.createdById = ownerUserId;

  const openInvoices = await prisma.salesInvoice.findMany({
    where,
    select: { customerId: true, grandTotal: true, receivedAmount: true, dueDate: true },
  });

  const asOnDt = new Date(`${asOn}T00:00:00.000Z`);
  let total = new Decimal(0);
  let overdue = new Decimal(0);
  let upcoming = new Decimal(0);
  let openCount = 0;
  let overdueCount = 0;
  let upcomingCount = 0;
  const customers = new Set();

  for (const inv of openInvoices) {
    const bal = new Decimal(inv.grandTotal || 0).minus(inv.receivedAmount || 0);
    if (bal.gt(0)) {
      total = total.plus(bal);
      openCount += 1;
      customers.add(inv.customerId);
      if (inv.dueDate && new Date(inv.dueDate) < asOnDt) {
        overdue = overdue.plus(bal);
        overdueCount += 1;
      } else {
        upcoming = upcoming.plus(bal);
        upcomingCount += 1;
      }
    }
  }

  return {
    value: formatMoney(total),
    upcomingAmount: formatMoney(upcoming),
    upcomingCount,
    overdueAmount: formatMoney(overdue),
    overdueCount,
    openCount,
    partyCount: customers.size,
    unit: 'INR',
    definition: 'Total unpaid balance across approved sales invoices as on date, split into upcoming (not yet due) and overdue (past due date).',
    drilldown: { reportKey: 'outstanding', filters: { partyType: 'CUSTOMER', asOn } },
  };
}

async function getVendorOutstanding({ asOn, ownerUserId = null }) {
  const where = { status: 'APPROVED', purchaseDate: { lte: new Date(`${asOn}T23:59:59.999Z`) } };
  if (ownerUserId) where.createdById = ownerUserId;

  const openPurchases = await prisma.purchase.findMany({
    where,
    select: { vendorId: true, netPayable: true, paidAmount: true, billDate: true, purchaseDate: true },
  });

  let total = new Decimal(0);
  let openCount = 0;
  const vendors = new Set();

  for (const pur of openPurchases) {
    const bal = new Decimal(pur.netPayable || 0).minus(pur.paidAmount || 0);
    if (bal.gt(0)) {
      total = total.plus(bal);
      openCount += 1;
      vendors.add(pur.vendorId);
    }
  }

  return {
    value: formatMoney(total),
    openCount,
    partyCount: vendors.size,
    unit: 'INR',
    definition: 'Total unpaid balance across approved purchases as on date.',
    drilldown: { reportKey: 'outstanding', filters: { partyType: 'VENDOR', asOn } },
  };
}

async function getCashAndBankToday({ todayStr }) {
  const dayRange = dateGteLte(todayStr, todayStr);
  const [rcptAgg, payAgg, expAgg] = await Promise.all([
    prisma.receipt.groupBy({
      by: ['paymentMode'],
      where: { status: 'APPROVED', receiptDate: dayRange },
      _sum: { receivedAmount: true },
    }),
    prisma.payment.groupBy({
      by: ['paymentMode'],
      where: { status: 'APPROVED', paymentDate: dayRange },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      by: ['paymentMode'],
      where: { status: 'APPROVED', expenseDate: dayRange },
      _sum: { totalAmount: true },
    }),
  ]);

  let cashIn = new Decimal(0);
  let cashOut = new Decimal(0);
  let bankIn = new Decimal(0);
  let bankOut = new Decimal(0);

  for (const r of rcptAgg) {
    const amt = new Decimal(r._sum.receivedAmount || 0);
    if (r.paymentMode === 'CASH') cashIn = cashIn.plus(amt);
    else bankIn = bankIn.plus(amt);
  }
  for (const p of payAgg) {
    const amt = new Decimal(p._sum.amount || 0);
    if (p.paymentMode === 'CASH') cashOut = cashOut.plus(amt);
    else bankOut = bankOut.plus(amt);
  }
  for (const e of expAgg) {
    const amt = new Decimal(e._sum.totalAmount || 0);
    if (e.paymentMode === 'CASH') cashOut = cashOut.plus(amt);
    else bankOut = bankOut.plus(amt);
  }

  return {
    todayCash: {
      value: formatMoney(cashIn.minus(cashOut)),
      inflow: formatMoney(cashIn),
      outflow: formatMoney(cashOut),
      unit: 'INR',
      definition: 'Net cash receipts minus cash payments/expenses for today.',
      drilldown: { reportKey: 'cash-book', filters: { from: todayStr, to: todayStr } },
    },
    todayBank: {
      value: formatMoney(bankIn.minus(bankOut)),
      inflow: formatMoney(bankIn),
      outflow: formatMoney(bankOut),
      unit: 'INR',
      definition: 'Net bank receipts minus bank payments/expenses for today.',
      drilldown: { reportKey: 'bank-book', filters: { from: todayStr, to: todayStr } },
    },
  };
}

async function getTotalStock() {
  const agg = await prisma.stockBalance.aggregate({ _sum: { quantityKg: true } });
  const lowAlerts = await prisma.stockAlert.count({ where: { status: 'OPEN' } });
  return {
    totalStock: {
      value: fmtQty(agg._sum.quantityKg || 0),
      unit: 'KG',
      definition: 'Total available stock balance across all warehouses in KG (from M5 stock ledger cache).',
      drilldown: { reportKey: 'stock', filters: {} },
    },
    lowStockCount: {
      value: String(lowAlerts),
      count: lowAlerts,
      unit: 'ALERTS',
      definition: 'Number of currently open low-stock alerts.',
      drilldown: { reportKey: 'stock', filters: { lowOnly: true } },
    },
  };
}

async function getPendingPickups({ ownerUserId = null, todayStr }) {
  const where = { status: { notIn: ['DELIVERED', 'CANCELLED'] } };
  if (ownerUserId) where.createdById = ownerUserId;
  const rows = await prisma.pickup.findMany({
    where,
    select: { pickupDate: true, expectedDeliveryDate: true, status: true },
  });
  const todayDt = new Date(`${todayStr}T00:00:00.000Z`);
  let overdue = 0;
  for (const r of rows) {
    const dueDt = r.expectedDeliveryDate || r.pickupDate;
    if (dueDt && new Date(dueDt) < todayDt) overdue += 1;
  }
  return {
    value: String(rows.length),
    count: rows.length,
    overdueCount: overdue,
    unit: 'PICKUPS',
    definition: 'Scheduled or in-transit pickups not yet delivered or cancelled.',
    drilldown: { reportKey: 'pickup', filters: {} },
  };
}

async function getPendingApprovals({ user }) {
  const isOwner = user.roleCode === 'OW';
  const [purchasePending, allPending] = await Promise.all([
    prisma.purchase.aggregate({
      where: { status: 'PENDING_APPROVAL' },
      _count: { _all: true },
      _sum: { netPayable: true },
    }),
    prisma.approvalRequest.findMany({
      where: { status: 'PENDING' },
      include: { steps: { where: { status: 'PENDING' }, select: { levelNo: true, approverRoleId: true } } },
    }),
  ]);

  const myCount = allPending.filter((r) => {
    const step = r.steps.find((s) => s.levelNo === r.currentLevelNo);
    return step && (isOwner || step.approverRoleId === user.roleId);
  }).length;

  return {
    pendingPurchaseApprovals: {
      value: String(purchasePending._count._all),
      amount: formatMoney(purchasePending._sum.netPayable || 0),
      unit: 'ITEMS',
      definition: 'Purchase vouchers currently awaiting approval.',
      drilldown: { reportKey: 'purchase', filters: { status: 'PENDING_APPROVAL' } },
    },
    myPendingApprovals: {
      value: String(myCount),
      unit: 'ITEMS',
      definition: 'Pending approval requests the signed-in user can act on now.',
      drilldown: { reportKey: null, filters: {} },
    },
  };
}

async function getImportsNeedingReview({ ownerUserId = null }) {
  const where = { status: { in: ['NEEDS_MAPPING', 'READY_FOR_REVIEW'] } };
  if (ownerUserId) where.uploadedById = ownerUserId;
  const count = await prisma.purchaseImportFile.count({ where });
  return {
    value: String(count),
    count,
    unit: 'FILES',
    definition: 'Purchase Excel import files awaiting column mapping or review.',
    drilldown: { reportKey: null, filters: {} },
  };
}

async function getUnreconciledBankItems() {
  const unmatchedRows = await prisma.bankStatementRow.count({
    where: { matchStatus: { in: ['UNMATCHED', 'SUGGESTED'] } },
  });
  return {
    value: String(unmatchedRows),
    count: unmatchedRows,
    unit: 'ROWS',
    definition: 'Bank statement rows awaiting match confirmation.',
    drilldown: { reportKey: 'bank-reconciliation', filters: {} },
  };
}

function buildFyMonths(fyStartYear) {
  const months = [];
  for (let i = 0; i < 12; i += 1) {
    const m = ((3 + i) % 12) + 1;
    const y = m >= 4 ? fyStartYear : fyStartYear + 1;
    months.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return months;
}

async function getSalesPurchaseTrend({ fyStartYear, ownerUserId = null, roleCode = 'OW' }) {
  const startDt = new Date(`${fyStartYear}-04-01T00:00:00.000Z`);
  const endDt = new Date(`${fyStartYear + 1}-03-31T23:59:59.999Z`);
  const purWhere = { status: 'APPROVED', purchaseDate: { gte: startDt, lte: endDt } };
  const invWhere = { status: 'APPROVED', invoiceDate: { gte: startDt, lte: endDt } };
  if (roleCode === 'PE' && ownerUserId) purWhere.createdById = ownerUserId;
  if (roleCode === 'SE' && ownerUserId) invWhere.createdById = ownerUserId;

  const [purchases, invoices] = await Promise.all([
    roleCode === 'SE' ? [] : prisma.purchase.findMany({ where: purWhere, select: { purchaseDate: true, netPayable: true } }),
    roleCode === 'PE' || roleCode === 'PM' ? [] : prisma.salesInvoice.findMany({ where: invWhere, select: { invoiceDate: true, grandTotal: true } }),
  ]);

  const months = buildFyMonths(fyStartYear);
  const buckets = new Map(months.map((m) => [m, { month: m, purchases: new Decimal(0), sales: new Decimal(0) }]));

  for (const p of purchases) {
    const key = new Date(p.purchaseDate).toISOString().slice(0, 7);
    if (buckets.has(key)) buckets.get(key).purchases = buckets.get(key).purchases.plus(p.netPayable || 0);
  }
  for (const inv of invoices) {
    const key = new Date(inv.invoiceDate).toISOString().slice(0, 7);
    if (buckets.has(key)) buckets.get(key).sales = buckets.get(key).sales.plus(inv.grandTotal || 0);
  }

  return months.map((m) => {
    const b = buckets.get(m);
    return { month: m, purchases: formatMoney(b.purchases), sales: formatMoney(b.sales) };
  });
}

async function getMonthlyIncomeExpense({ fyStartYear }) {
  const startDt = new Date(`${fyStartYear}-04-01T00:00:00.000Z`);
  const endDt = new Date(`${fyStartYear + 1}-03-31T23:59:59.999Z`);
  const todayStr = toDateOnlyStr(new Date());
  const todayDt = new Date(`${todayStr}T00:00:00.000Z`);
  const [invoices, expenses] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: { status: 'APPROVED', invoiceDate: { gte: startDt, lte: endDt } },
      select: { invoiceDate: true, dueDate: true, grandTotal: true, receivedAmount: true },
    }),
    prisma.expense.findMany({
      where: { status: 'APPROVED', expenseDate: { gte: startDt, lte: endDt } },
      select: { expenseDate: true, totalAmount: true },
    }),
  ]);
  const months = buildFyMonths(fyStartYear);
  const buckets = new Map(
    months.map((m) => [
      m,
      { month: m, income: new Decimal(0), upcoming: new Decimal(0), due: new Decimal(0), expense: new Decimal(0) },
    ])
  );
  for (const inv of invoices) {
    const key = new Date(inv.invoiceDate).toISOString().slice(0, 7);
    if (!buckets.has(key)) continue;
    const b = buckets.get(key);
    const received = new Decimal(inv.receivedAmount || 0);
    const unpaid = Decimal.max(0, new Decimal(inv.grandTotal || 0).minus(received));
    // Only payments actually received from customers count as realized income/profit
    b.income = b.income.plus(received);
    if (unpaid.gt(0)) {
      if (inv.dueDate && new Date(inv.dueDate) < todayDt) {
        b.due = b.due.plus(unpaid);
      } else {
        b.upcoming = b.upcoming.plus(unpaid);
      }
    }
  }
  for (const exp of expenses) {
    const key = new Date(exp.expenseDate).toISOString().slice(0, 7);
    if (buckets.has(key)) buckets.get(key).expense = buckets.get(key).expense.plus(exp.totalAmount || 0);
  }
  return months.map((m) => {
    const b = buckets.get(m);
    return {
      month: m,
      income: formatMoney(b.income),
      upcoming: formatMoney(b.upcoming),
      due: formatMoney(b.due),
      expense: formatMoney(b.expense),
      net: formatMoney(b.income.minus(b.expense)),
    };
  });
}

async function getCollectionsTrend({ fyStartYear }) {
  const startDt = new Date(`${fyStartYear}-04-01T00:00:00.000Z`);
  const endDt = new Date(`${fyStartYear + 1}-03-31T23:59:59.999Z`);
  const [receipts, payments] = await Promise.all([
    prisma.receipt.findMany({ where: { status: 'APPROVED', receiptDate: { gte: startDt, lte: endDt } }, select: { receiptDate: true, receivedAmount: true } }),
    prisma.payment.findMany({ where: { status: 'APPROVED', paymentDate: { gte: startDt, lte: endDt } }, select: { paymentDate: true, amount: true } }),
  ]);
  const months = buildFyMonths(fyStartYear);
  const buckets = new Map(months.map((m) => [m, { month: m, receipts: new Decimal(0), payments: new Decimal(0) }]));
  for (const r of receipts) {
    const key = new Date(r.receiptDate).toISOString().slice(0, 7);
    if (buckets.has(key)) buckets.get(key).receipts = buckets.get(key).receipts.plus(r.receivedAmount || 0);
  }
  for (const p of payments) {
    const key = new Date(p.paymentDate).toISOString().slice(0, 7);
    if (buckets.has(key)) buckets.get(key).payments = buckets.get(key).payments.plus(p.amount || 0);
  }
  return months.map((m) => {
    const b = buckets.get(m);
    return { month: m, receipts: formatMoney(b.receipts), payments: formatMoney(b.payments) };
  });
}

async function getTopCustomersByOutstanding({ asOn, limit = 5, ownerUserId = null }) {
  const where = { status: 'APPROVED', invoiceDate: { lte: new Date(`${asOn}T23:59:59.999Z`) } };
  if (ownerUserId) where.createdById = ownerUserId;
  const rows = await prisma.salesInvoice.findMany({
    where,
    select: { customerId: true, grandTotal: true, receivedAmount: true, customer: { select: { name: true, code: true } } },
  });
  const map = new Map();
  for (const inv of rows) {
    const bal = new Decimal(inv.grandTotal || 0).minus(inv.receivedAmount || 0);
    if (bal.lte(0)) continue;
    const curr = map.get(inv.customerId) || { id: inv.customerId, code: inv.customer?.code || '-', name: inv.customer?.name || '-', amount: new Decimal(0) };
    curr.amount = curr.amount.plus(bal);
    map.set(inv.customerId, curr);
  }
  return [...map.values()]
    .sort((a, b) => b.amount.cmp(a.amount))
    .slice(0, limit)
    .map((x) => ({ id: x.id, code: x.code, name: x.name, amount: formatMoney(x.amount) }));
}

async function getTopVendorsByPayable({ asOn, limit = 5, ownerUserId = null }) {
  const where = { status: 'APPROVED', purchaseDate: { lte: new Date(`${asOn}T23:59:59.999Z`) } };
  if (ownerUserId) where.createdById = ownerUserId;
  const rows = await prisma.purchase.findMany({
    where,
    select: { vendorId: true, netPayable: true, paidAmount: true, vendor: { select: { name: true, code: true } } },
  });
  const map = new Map();
  for (const p of rows) {
    const bal = new Decimal(p.netPayable || 0).minus(p.paidAmount || 0);
    if (bal.lte(0)) continue;
    const curr = map.get(p.vendorId) || { id: p.vendorId, code: p.vendor?.code || '-', name: p.vendor?.name || '-', amount: new Decimal(0) };
    curr.amount = curr.amount.plus(bal);
    map.set(p.vendorId, curr);
  }
  return [...map.values()]
    .sort((a, b) => b.amount.cmp(a.amount))
    .slice(0, limit)
    .map((x) => ({ id: x.id, code: x.code, name: x.name, amount: formatMoney(x.amount) }));
}

async function getTopProductsBySales({ from, to, limit = 5, ownerUserId = null }) {
  const where = { invoice: { status: 'APPROVED', invoiceDate: dateGteLte(from, to) } };
  if (ownerUserId) where.invoice.createdById = ownerUserId;
  const lines = await prisma.salesInvoiceLine.findMany({
    where,
    select: { productId: true, lineTotal: true, quantityKg: true, product: { select: { code: true, name: true } } },
  });
  const map = new Map();
  for (const l of lines) {
    const curr = map.get(l.productId) || { id: l.productId, code: l.product?.code || '-', name: l.product?.name || '-', amount: new Decimal(0), weightKg: new Decimal(0) };
    curr.amount = curr.amount.plus(l.lineTotal || 0);
    curr.weightKg = curr.weightKg.plus(l.quantityKg || 0);
    map.set(l.productId, curr);
  }
  return [...map.values()]
    .sort((a, b) => b.amount.cmp(a.amount))
    .slice(0, limit)
    .map((x) => ({ id: x.id, code: x.code, name: x.name, amount: formatMoney(x.amount), weightKg: x.weightKg.toFixed(3) }));
}

module.exports = {
  resolvePeriodBounds,
  getTotalPurchases,
  getTotalSales,
  getCustomerOutstanding,
  getVendorOutstanding,
  getCashAndBankToday,
  getTotalStock,
  getPendingPickups,
  getPendingApprovals,
  getImportsNeedingReview,
  getUnreconciledBankItems,
  getSalesPurchaseTrend,
  getMonthlyIncomeExpense,
  getCollectionsTrend,
  getTopCustomersByOutstanding,
  getTopVendorsByPayable,
  getTopProductsBySales,
  formatMoney,
};
