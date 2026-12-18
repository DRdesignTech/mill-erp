const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parseCalendarDate, formatCalendarDate, getTodayIstDateString } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const financeAttachmentService = require('./financeAttachmentService');

function diffDaysCalendar(laterDateStr, earlierDateStr) {
  const a = parseCalendarDate(laterDateStr);
  const b = parseCalendarDate(earlierDateStr);
  if (!a || !b) return 0;
  return Math.floor((a.getTime() - b.getTime()) / 86400000);
}

/**
 * Customer Outstanding Detail:
 *  - Control account ledger balance (1100 SUNDRY_DEBTORS)
 *  - Open approved invoices (balanceAmount > 0) with overdue days
 *  - Unallocated receipts & credits
 *  - Pending approval invoices & available credit limit
 */
async function getCustomerOutstanding(customerId, { asOfDate = null } = {}) {
  const customer = await prisma.party.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      code: true,
      type: true,
      name: true,
      mobile: true,
      gstin: true,
      stateCode: true,
      creditLimit: true,
      paymentTermsDays: true,
      isActive: true,
    },
  });
  if (!customer || customer.type !== 'CUSTOMER') {
    throw new AppError('NOT_FOUND', 'Customer not found');
  }

  const refDateStr = asOfDate || getTodayIstDateString();
  const debtorsAcc = await resolveAccountByCode(prisma, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);

  const [ledgerRows, openInvoices, pendingAgg, unallocatedReceipts] = await Promise.all([
    prisma.$queryRaw`
      SELECT COALESCE(SUM(jl."debit" - jl."credit"), 0) AS "netDr"
      FROM "journal_lines" jl
      INNER JOIN "journal_entries" je ON je."id" = jl."entry_id"
      WHERE jl."account_id" = ${debtorsAcc.id}::uuid
        AND jl."party_id" = ${customerId}::uuid
    `,
    prisma.salesInvoice.findMany({
      where: {
        customerId,
        status: 'APPROVED',
        balanceAmount: { gt: '0.00' },
      },
      orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }],
      select: {
        id: true,
        invoiceNumber: true,
        invoiceDate: true,
        dueDate: true,
        grandTotal: true,
        receivedAmount: true,
        balanceAmount: true,
        paymentStatus: true,
      },
    }),
    prisma.salesInvoice.aggregate({
      where: { customerId, status: 'PENDING_APPROVAL' },
      _sum: { grandTotal: true },
    }),
    prisma.receipt.findMany({
      where: {
        customerId,
        status: 'APPROVED',
        unallocatedAmount: { gt: '0.00' },
      },
      orderBy: [{ receiptDate: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        receiptNumber: true,
        receiptDate: true,
        paymentMode: true,
        receivedAmount: true,
        allocatedAmount: true,
        unallocatedAmount: true,
      },
    }),
  ]);

  const ledgerBalanceD = toDecimal(ledgerRows[0]?.netDr || 0).toDecimalPlaces(2);
  const pendingApprovalD = toDecimal(pendingAgg._sum.grandTotal || 0).toDecimalPlaces(2);

  let openInvoicesTotalD = new Decimal(0);
  let overdueTotalD = new Decimal(0);
  const formattedInvoices = openInvoices.map((inv) => {
    const dueStr = formatCalendarDate(inv.dueDate);
    const daysPastDue = diffDaysCalendar(refDateStr, dueStr);
    const daysOverdue = daysPastDue > 0 ? daysPastDue : 0;
    const balD = toDecimal(inv.balanceAmount).toDecimalPlaces(2);
    openInvoicesTotalD = openInvoicesTotalD.plus(balD);
    if (daysOverdue > 0) overdueTotalD = overdueTotalD.plus(balD);
    return {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: formatCalendarDate(inv.invoiceDate),
      dueDate: dueStr,
      grandTotal: formatMoney(inv.grandTotal),
      receivedAmount: formatMoney(inv.receivedAmount),
      balanceAmount: formatMoney(balD),
      paymentStatus: inv.paymentStatus,
      daysOverdue,
    };
  });

  // Include Part B unallocated credit notes / sales returns & approved sales debit notes if present
  let unallocatedCreditsD = new Decimal(0);
  const formattedReceipts = unallocatedReceipts.map((r) => {
    const unalloc = toDecimal(r.unallocatedAmount).toDecimalPlaces(2);
    unallocatedCreditsD = unallocatedCreditsD.plus(unalloc);
    return {
      id: r.id,
      receiptNumber: r.receiptNumber,
      receiptDate: formatCalendarDate(r.receiptDate),
      paymentMode: r.paymentMode,
      receivedAmount: formatMoney(r.receivedAmount),
      allocatedAmount: formatMoney(r.allocatedAmount),
      unallocatedAmount: formatMoney(unalloc),
    };
  });

  const unallocatedCreditsList = [...formattedReceipts];
  if (typeof prisma.adjustmentNote?.findMany === 'function') {
    const openCreditNotes = await prisma.adjustmentNote.findMany({
      where: {
        partyId: customerId,
        noteType: 'SALES_CREDIT',
        status: 'APPROVED',
        unallocatedAmount: { gt: '0.00' },
      },
      select: { id: true, noteNumber: true, noteDate: true, totalAmount: true, unallocatedAmount: true },
    });
    for (const cn of openCreditNotes) {
      const u = toDecimal(cn.unallocatedAmount).toDecimalPlaces(2);
      unallocatedCreditsD = unallocatedCreditsD.plus(u);
      unallocatedCreditsList.push({
        id: cn.id,
        type: 'CREDIT_NOTE',
        number: cn.noteNumber,
        date: formatCalendarDate(cn.noteDate),
        totalAmount: formatMoney(cn.totalAmount),
        unallocatedAmount: formatMoney(u),
      });
    }
  }
  if (typeof prisma.salesReturn?.findMany === 'function') {
    const openSalesReturns = await prisma.salesReturn.findMany({
      where: {
        customerId,
        status: 'APPROVED',
        unallocatedAmount: { gt: '0.00' },
      },
      select: { id: true, returnNumber: true, returnDate: true, totalAmount: true, unallocatedAmount: true },
    });
    for (const sr of openSalesReturns) {
      const u = toDecimal(sr.unallocatedAmount).toDecimalPlaces(2);
      unallocatedCreditsD = unallocatedCreditsD.plus(u);
      unallocatedCreditsList.push({
        id: sr.id,
        type: 'SALES_RETURN',
        number: sr.returnNumber,
        date: formatCalendarDate(sr.returnDate),
        totalAmount: formatMoney(sr.totalAmount),
        unallocatedAmount: formatMoney(u),
      });
    }
  }

  const creditLimitD = customer.creditLimit !== null && customer.creditLimit !== undefined
    ? toDecimal(customer.creditLimit).toDecimalPlaces(2)
    : null;
  const availableCreditD = creditLimitD !== null
    ? creditLimitD.minus(ledgerBalanceD).minus(pendingApprovalD).toDecimalPlaces(2)
    : null;

  return {
    customer: {
      ...customer,
      creditLimit: creditLimitD !== null ? formatMoney(creditLimitD) : null,
    },
    asOfDate: refDateStr,
    ledgerBalance: formatMoney(ledgerBalanceD),
    openInvoicesTotal: formatMoney(openInvoicesTotalD),
    overdueAmount: formatMoney(overdueTotalD),
    unallocatedCreditsTotal: formatMoney(unallocatedCreditsD),
    netOutstanding: formatMoney(openInvoicesTotalD.minus(unallocatedCreditsD)),
    pendingApprovalInvoicesTotal: formatMoney(pendingApprovalD),
    creditLimit: creditLimitD !== null ? formatMoney(creditLimitD) : null,
    availableCredit: availableCreditD !== null ? formatMoney(availableCreditD) : null,
    openInvoices: formattedInvoices,
    unallocatedReceipts: formattedReceipts,
    unallocatedCredits: unallocatedCreditsList,
  };
}

/**
 * Customer Payment History: receipts with payment details and attachment metadata.
 */
async function getCustomerPaymentHistory(customerId, query = {}) {
  const customer = await prisma.party.findUnique({
    where: { id: customerId },
    select: { id: true, type: true, code: true, name: true },
  });
  if (!customer || customer.type !== 'CUSTOMER') {
    throw new AppError('NOT_FOUND', 'Customer not found');
  }

  const { page, pageSize, skip } = parsePagination(query);
  const where = { customerId };
  if (query.status) where.status = query.status;
  if (query.paymentMode) where.paymentMode = query.paymentMode;
  if (query.from || query.to) {
    where.receiptDate = {};
    if (query.from) where.receiptDate.gte = parseCalendarDate(query.from);
    if (query.to) where.receiptDate.lte = parseCalendarDate(query.to);
  }

  const [rows, total] = await Promise.all([
    prisma.receipt.findMany({
      where,
      include: {
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ receiptDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.receipt.count({ where }),
  ]);

  const attMap = await financeAttachmentService.listAttachmentsMapForOwners(
    prisma,
    'RECEIPT',
    rows.map((r) => r.id)
  );

  const items = rows.map((r) => ({
    id: r.id,
    receiptNumber: r.receiptNumber,
    receiptDate: formatCalendarDate(r.receiptDate),
    receivedAmount: formatMoney(r.receivedAmount),
    allocatedAmount: formatMoney(r.allocatedAmount),
    unallocatedAmount: formatMoney(r.unallocatedAmount),
    paymentMode: r.paymentMode,
    companyBankAccountId: r.companyBankAccountId,
    companyBankAccount: r.companyBankAccount || null,
    transactionId: r.transactionId,
    rrn: r.rrn,
    utr: r.utr,
    transactionDate: formatCalendarDate(r.transactionDate),
    counterpartyBank: r.counterpartyBank,
    counterpartyUpi: r.counterpartyUpi,
    instrumentNumber: r.instrumentNumber,
    instrumentDate: formatCalendarDate(r.instrumentDate),
    reconciliationStatus: r.reconciliationStatus,
    status: r.status,
    remarks: r.remarks,
    createdBy: r.createdBy || null,
    createdAt: r.createdAt,
    attachments: attMap.get(r.id) || [],
  }));

  return { customer, items, total, page, pageSize };
}

/**
 * Customer Outstanding & Ageing Report (SQL-aggregated across all customers, paged + full-range totals).
 */
async function getCustomerOutstandingReport(query = {}, { actorUserId = null, canViewAll = true } = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const refDateStr = query.asOfDate || getTodayIstDateString();
  const debtorsAcc = await resolveAccountByCode(prisma, SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS);

  let allowedCustomerIds = null;
  if (!canViewAll && actorUserId) {
    const ownedRows = await prisma.party.findMany({
      where: {
        type: 'CUSTOMER',
        OR: [
          { createdById: actorUserId },
          { salesInvoices: { some: { createdById: actorUserId } } },
        ],
      },
      select: { id: true },
    });
    allowedCustomerIds = new Set(ownedRows.map((c) => c.id));
  }

  const customerWhere = { type: 'CUSTOMER' };
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    customerWhere.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { code: { contains: term, mode: 'insensitive' } },
      { city: { contains: term, mode: 'insensitive' } },
    ];
  }

  const [customers, ledgerAggRows, openInvoices, unallocatedReceipts] = await Promise.all([
    prisma.party.findMany({
      where: customerWhere,
      select: { id: true, code: true, name: true, mobile: true, city: true, creditLimit: true, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.$queryRaw`
      SELECT jl."party_id" AS "partyId", COALESCE(SUM(jl."debit" - jl."credit"), 0) AS "netDr"
      FROM "journal_lines" jl
      WHERE jl."account_id" = ${debtorsAcc.id}::uuid
        AND jl."party_id" IS NOT NULL
      GROUP BY jl."party_id"
    `,
    prisma.salesInvoice.findMany({
      where: { status: 'APPROVED', balanceAmount: { gt: '0.00' } },
      select: { customerId: true, dueDate: true, balanceAmount: true },
    }),
    prisma.receipt.groupBy({
      by: ['customerId'],
      where: { status: 'APPROVED', unallocatedAmount: { gt: '0.00' } },
      _sum: { unallocatedAmount: true },
    }),
  ]);

  const ledgerMap = new Map(ledgerAggRows.map((r) => [r.partyId, toDecimal(r.netDr || 0).toDecimalPlaces(2)]));
  const unallocMap = new Map(unallocatedReceipts.map((r) => [r.customerId, toDecimal(r._sum.unallocatedAmount || 0).toDecimalPlaces(2)]));

  const invoiceStatsMap = new Map();
  for (const inv of openInvoices) {
    if (!invoiceStatsMap.has(inv.customerId)) {
      invoiceStatsMap.set(inv.customerId, {
        openInvoicesTotal: new Decimal(0),
        currentNotDue: new Decimal(0),
        overdueAmount: new Decimal(0),
        bucket0to30: new Decimal(0),
        bucket31to60: new Decimal(0),
        bucket61to90: new Decimal(0),
        bucketOver90: new Decimal(0),
        openCount: 0,
      });
    }
    const s = invoiceStatsMap.get(inv.customerId);
    const bal = toDecimal(inv.balanceAmount).toDecimalPlaces(2);
    const daysPastDue = diffDaysCalendar(refDateStr, formatCalendarDate(inv.dueDate));
    s.openCount += 1;
    s.openInvoicesTotal = s.openInvoicesTotal.plus(bal);

    if (daysPastDue <= 0) {
      s.currentNotDue = s.currentNotDue.plus(bal);
    } else {
      s.overdueAmount = s.overdueAmount.plus(bal);
      if (daysPastDue <= 30) s.bucket0to30 = s.bucket0to30.plus(bal);
      else if (daysPastDue <= 60) s.bucket31to60 = s.bucket31to60.plus(bal);
      else if (daysPastDue <= 90) s.bucket61to90 = s.bucket61to90.plus(bal);
      else s.bucketOver90 = s.bucketOver90.plus(bal);
    }
  }

  let rows = customers
    .filter((c) => !allowedCustomerIds || allowedCustomerIds.has(c.id))
    .map((c) => {
      const ledgerBal = ledgerMap.get(c.id) || new Decimal(0);
      const unalloc = unallocMap.get(c.id) || new Decimal(0);
      const invStat = invoiceStatsMap.get(c.id) || {
        openInvoicesTotal: new Decimal(0),
        currentNotDue: new Decimal(0),
        overdueAmount: new Decimal(0),
        bucket0to30: new Decimal(0),
        bucket31to60: new Decimal(0),
        bucket61to90: new Decimal(0),
        bucketOver90: new Decimal(0),
        openCount: 0,
      };
      return {
        customerId: c.id,
        customerCode: c.code,
        customerName: c.name,
        mobile: c.mobile,
        city: c.city,
        creditLimit: c.creditLimit !== null && c.creditLimit !== undefined ? formatMoney(c.creditLimit) : null,
        openInvoicesCount: invStat.openCount,
        openInvoicesTotal: formatMoney(invStat.openInvoicesTotal),
        unallocatedReceipts: formatMoney(unalloc),
        ledgerBalance: formatMoney(ledgerBal),
        currentNotDue: formatMoney(invStat.currentNotDue),
        overdueAmount: formatMoney(invStat.overdueAmount),
        ageing: {
          days0to30: formatMoney(invStat.bucket0to30),
          days31to60: formatMoney(invStat.bucket31to60),
          days61to90: formatMoney(invStat.bucket61to90),
          daysOver90: formatMoney(invStat.bucketOver90),
        },
        _numBalance: ledgerBal,
        _numOverdue: invStat.overdueAmount,
      };
    });

  if (String(query.nonZeroOnly) !== 'false') {
    rows = rows.filter((r) => !r._numBalance.isZero() || !toDecimal(r.openInvoicesTotal).isZero());
  }
  if (String(query.overdueOnly) === 'true') {
    rows = rows.filter((r) => r._numOverdue.gt(0));
  }

  const sortField = String(query.sort || '-ledgerBalance');
  const desc = sortField.startsWith('-');
  const key = desc ? sortField.slice(1) : sortField;
  rows.sort((a, b) => {
    let cmp = 0;
    if (key === 'customerName') cmp = a.customerName.localeCompare(b.customerName);
    else if (key === 'overdueAmount') cmp = a._numOverdue.comparedTo(b._numOverdue);
    else cmp = a._numBalance.comparedTo(b._numBalance);
    return desc ? -cmp : cmp;
  });

  const totals = rows.reduce(
    (acc, r) => ({
      ledgerBalance: acc.ledgerBalance.plus(r._numBalance),
      openInvoicesTotal: acc.openInvoicesTotal.plus(r.openInvoicesTotal),
      unallocatedReceipts: acc.unallocatedReceipts.plus(r.unallocatedReceipts),
      currentNotDue: acc.currentNotDue.plus(r.currentNotDue),
      overdueAmount: acc.overdueAmount.plus(r._numOverdue),
      days0to30: acc.days0to30.plus(r.ageing.days0to30),
      days31to60: acc.days31to60.plus(r.ageing.days31to60),
      days61to90: acc.days61to90.plus(r.ageing.days61to90),
      daysOver90: acc.daysOver90.plus(r.ageing.daysOver90),
    }),
    {
      ledgerBalance: new Decimal(0),
      openInvoicesTotal: new Decimal(0),
      unallocatedReceipts: new Decimal(0),
      currentNotDue: new Decimal(0),
      overdueAmount: new Decimal(0),
      days0to30: new Decimal(0),
      days31to60: new Decimal(0),
      days61to90: new Decimal(0),
      daysOver90: new Decimal(0),
    }
  );

  const paged = rows.slice(skip, skip + pageSize).map(({ _numBalance, _numOverdue, ...clean }) => clean);

  return {
    items: paged,
    total: rows.length,
    page,
    pageSize,
    asOfDate: refDateStr,
    summaryTotals: {
      ledgerBalance: formatMoney(totals.ledgerBalance),
      openInvoicesTotal: formatMoney(totals.openInvoicesTotal),
      unallocatedReceipts: formatMoney(totals.unallocatedReceipts),
      currentNotDue: formatMoney(totals.currentNotDue),
      overdueAmount: formatMoney(totals.overdueAmount),
      ageing: {
        days0to30: formatMoney(totals.days0to30),
        days31to60: formatMoney(totals.days31to60),
        days61to90: formatMoney(totals.days61to90),
        daysOver90: formatMoney(totals.daysOver90),
      },
    },
  };
}

function addDaysCalendarStr(dateStr, days) {
  const d = parseCalendarDate(dateStr);
  if (!d) return dateStr;
  return formatCalendarDate(new Date(d.getTime() + Number(days || 0) * 86400000));
}

async function getVendorOutstanding(vendorId, { asOfDate = null } = {}) {
  const vendor = await prisma.party.findUnique({
    where: { id: vendorId },
    select: {
      id: true,
      code: true,
      type: true,
      name: true,
      mobile: true,
      gstin: true,
      stateCode: true,
      paymentTermsDays: true,
      isActive: true,
    },
  });
  if (!vendor || vendor.type !== 'VENDOR') {
    throw new AppError('NOT_FOUND', 'Vendor not found');
  }

  const refDateStr = asOfDate || getTodayIstDateString();
  const creditorsAcc = await resolveAccountByCode(prisma, SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS);

  const [ledgerRows, approvedPurchases, returnAggs, unallocatedPayments, unallocatedDebitNotes] = await Promise.all([
    prisma.$queryRaw`
      SELECT COALESCE(SUM(jl."credit" - jl."debit"), 0) AS "netCr"
      FROM "journal_lines" jl
      WHERE jl."account_id" = ${creditorsAcc.id}::uuid
        AND jl."party_id" = ${vendorId}::uuid
    `,
    prisma.purchase.findMany({
      where: {
        vendorId,
        status: 'APPROVED',
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
      },
      orderBy: { purchaseDate: 'asc' },
      select: {
        id: true,
        voucherNumber: true,
        purchaseDate: true,
        billNumber: true,
        netPayable: true,
        paidAmount: true,
        paymentStatus: true,
      },
    }),
    prisma.purchaseReturn.groupBy({
      by: ['purchaseId'],
      where: { vendorId, status: 'APPROVED' },
      _sum: { netAmount: true },
    }),
    prisma.payment.findMany({
      where: {
        partyId: vendorId,
        payeeType: 'VENDOR',
        status: 'APPROVED',
        unallocatedAmount: { gt: '0.00' },
      },
      orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        paymentNumber: true,
        paymentDate: true,
        paymentMode: true,
        amount: true,
        allocatedAmount: true,
        unallocatedAmount: true,
      },
    }),
    prisma.adjustmentNote.findMany({
      where: {
        partyId: vendorId,
        noteType: 'PURCHASE_DEBIT',
        status: 'APPROVED',
        unallocatedAmount: { gt: '0.00' },
      },
      select: { id: true, noteNumber: true, noteDate: true, totalAmount: true, unallocatedAmount: true },
    }),
  ]);

  const retMap = new Map(returnAggs.map((r) => [r.purchaseId, toDecimal(r._sum.netAmount || 0)]));
  const ledgerBalanceD = toDecimal(ledgerRows[0]?.netCr || 0).toDecimalPlaces(2);
  const termsDays = vendor.paymentTermsDays || 0;

  let openPurchasesTotalD = new Decimal(0);
  let overdueTotalD = new Decimal(0);
  const openPurchases = [];

  for (const pur of approvedPurchases) {
    const retAmt = retMap.get(pur.id) || new Decimal(0);
    const effectiveTotal = Decimal.max(0, toDecimal(pur.netPayable).minus(retAmt)).toDecimalPlaces(2);
    const balanceD = Decimal.max(0, effectiveTotal.minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);
    if (balanceD.lte(0)) continue;

    const purDateStr = formatCalendarDate(pur.purchaseDate);
    const dueStr = addDaysCalendarStr(purDateStr, termsDays);
    const daysPastDue = diffDaysCalendar(refDateStr, dueStr);
    const daysOverdue = daysPastDue > 0 ? daysPastDue : 0;

    openPurchasesTotalD = openPurchasesTotalD.plus(balanceD);
    if (daysOverdue > 0) overdueTotalD = overdueTotalD.plus(balanceD);

    openPurchases.push({
      id: pur.id,
      voucherNumber: pur.voucherNumber,
      purchaseDate: purDateStr,
      dueDate: dueStr,
      billNumber: pur.billNumber,
      netPayable: formatMoney(effectiveTotal),
      paidAmount: formatMoney(pur.paidAmount),
      balancePayable: formatMoney(balanceD),
      paymentStatus: pur.paymentStatus,
      daysOverdue,
    });
  }

  let unallocatedDebitsD = new Decimal(0);
  const unallocatedPaymentsFormatted = unallocatedPayments.map((p) => {
    const u = toDecimal(p.unallocatedAmount).toDecimalPlaces(2);
    unallocatedDebitsD = unallocatedDebitsD.plus(u);
    return {
      id: p.id,
      type: 'PAYMENT',
      number: p.paymentNumber,
      date: formatCalendarDate(p.paymentDate),
      paymentMode: p.paymentMode,
      amount: formatMoney(p.amount),
      allocatedAmount: formatMoney(p.allocatedAmount),
      unallocatedAmount: formatMoney(u),
    };
  });
  for (const dn of unallocatedDebitNotes) {
    const u = toDecimal(dn.unallocatedAmount).toDecimalPlaces(2);
    unallocatedDebitsD = unallocatedDebitsD.plus(u);
    unallocatedPaymentsFormatted.push({
      id: dn.id,
      type: 'DEBIT_NOTE',
      number: dn.noteNumber,
      date: formatCalendarDate(dn.noteDate),
      amount: formatMoney(dn.totalAmount),
      unallocatedAmount: formatMoney(u),
    });
  }

  return {
    vendor,
    asOfDate: refDateStr,
    ledgerBalance: formatMoney(ledgerBalanceD),
    openPurchasesTotal: formatMoney(openPurchasesTotalD),
    overdueAmount: formatMoney(overdueTotalD),
    unallocatedPaymentsTotal: formatMoney(unallocatedDebitsD),
    netOutstanding: formatMoney(openPurchasesTotalD.minus(unallocatedDebitsD)),
    openPurchases,
    unallocatedPayments: unallocatedPaymentsFormatted,
  };
}

async function getVendorPaymentHistory(vendorId, query = {}) {
  const vendor = await prisma.party.findUnique({
    where: { id: vendorId },
    select: { id: true, type: true, code: true, name: true },
  });
  if (!vendor || vendor.type !== 'VENDOR') {
    throw new AppError('NOT_FOUND', 'Vendor not found');
  }

  const { page, pageSize, skip } = parsePagination(query);
  const where = { partyId: vendorId, payeeType: 'VENDOR' };
  if (query.status) where.status = query.status;
  if (query.paymentMode) where.paymentMode = query.paymentMode;
  if (query.from || query.to) {
    where.paymentDate = {};
    if (query.from) where.paymentDate.gte = parseCalendarDate(query.from);
    if (query.to) where.paymentDate.lte = parseCalendarDate(query.to);
  }

  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: {
        companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } },
        createdBy: { select: { id: true, userCode: true, name: true } },
      },
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: pageSize,
    }),
    prisma.payment.count({ where }),
  ]);

  const attMap = await financeAttachmentService.listAttachmentsMapForOwners(
    prisma,
    'PAYMENT',
    rows.map((r) => r.id)
  );

  return {
    vendor,
    items: rows.map((p) => ({
      id: p.id,
      paymentNumber: p.paymentNumber,
      paymentDate: formatCalendarDate(p.paymentDate),
      amount: formatMoney(p.amount),
      allocatedAmount: formatMoney(p.allocatedAmount),
      unallocatedAmount: formatMoney(p.unallocatedAmount),
      paymentMode: p.paymentMode,
      companyBankAccountId: p.companyBankAccountId,
      companyBankAccount: p.companyBankAccount || null,
      transactionId: p.transactionId,
      rrn: p.rrn,
      utr: p.utr,
      transactionDate: formatCalendarDate(p.transactionDate),
      counterpartyBank: p.counterpartyBank,
      counterpartyUpi: p.counterpartyUpi,
      instrumentNumber: p.instrumentNumber,
      instrumentDate: formatCalendarDate(p.instrumentDate),
      reconciliationStatus: p.reconciliationStatus,
      status: p.status,
      remarks: p.remarks,
      createdBy: p.createdBy || null,
      createdAt: p.createdAt,
      attachments: attMap.get(p.id) || [],
    })),
    total,
    page,
    pageSize,
  };
}

async function getVendorOutstandingReport(query = {}) {
  const { page, pageSize, skip } = parsePagination(query);
  const refDateStr = query.asOfDate || getTodayIstDateString();
  const creditorsAcc = await resolveAccountByCode(prisma, SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS);

  const vendorWhere = { type: 'VENDOR' };
  if (query.q && query.q.trim()) {
    const term = query.q.trim();
    vendorWhere.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { code: { contains: term, mode: 'insensitive' } },
      { city: { contains: term, mode: 'insensitive' } },
    ];
  }

  const [vendors, ledgerAggRows, openPurchases, returnAggs, unallocPayments] = await Promise.all([
    prisma.party.findMany({
      where: vendorWhere,
      select: { id: true, code: true, name: true, mobile: true, city: true, paymentTermsDays: true, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.$queryRaw`
      SELECT jl."party_id" AS "partyId", COALESCE(SUM(jl."credit" - jl."debit"), 0) AS "netCr"
      FROM "journal_lines" jl
      WHERE jl."account_id" = ${creditorsAcc.id}::uuid
        AND jl."party_id" IS NOT NULL
      GROUP BY jl."party_id"
    `,
    prisma.purchase.findMany({
      where: { status: 'APPROVED', paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
      select: { id: true, vendorId: true, purchaseDate: true, netPayable: true, paidAmount: true },
    }),
    prisma.purchaseReturn.groupBy({
      by: ['purchaseId'],
      where: { status: 'APPROVED' },
      _sum: { netAmount: true },
    }),
    prisma.payment.groupBy({
      by: ['partyId'],
      where: { payeeType: 'VENDOR', status: 'APPROVED', unallocatedAmount: { gt: '0.00' } },
      _sum: { unallocatedAmount: true },
    }),
  ]);

  const termsMap = new Map(vendors.map((v) => [v.id, v.paymentTermsDays || 0]));
  const retMap = new Map(returnAggs.map((r) => [r.purchaseId, toDecimal(r._sum.netAmount || 0)]));
  const ledgerMap = new Map(ledgerAggRows.map((r) => [r.partyId, toDecimal(r.netCr || 0).toDecimalPlaces(2)]));
  const unallocMap = new Map(unallocPayments.map((r) => [r.partyId, toDecimal(r._sum.unallocatedAmount || 0).toDecimalPlaces(2)]));

  const purStatsMap = new Map();
  for (const pur of openPurchases) {
    const retAmt = retMap.get(pur.id) || new Decimal(0);
    const effTotal = Decimal.max(0, toDecimal(pur.netPayable).minus(retAmt)).toDecimalPlaces(2);
    const bal = Decimal.max(0, effTotal.minus(toDecimal(pur.paidAmount || 0))).toDecimalPlaces(2);
    if (bal.lte(0)) continue;

    if (!purStatsMap.has(pur.vendorId)) {
      purStatsMap.set(pur.vendorId, {
        openPurchasesTotal: new Decimal(0),
        currentNotDue: new Decimal(0),
        overdueAmount: new Decimal(0),
        bucket0to30: new Decimal(0),
        bucket31to60: new Decimal(0),
        bucket61to90: new Decimal(0),
        bucketOver90: new Decimal(0),
        openCount: 0,
      });
    }
    const s = purStatsMap.get(pur.vendorId);
    const dueStr = addDaysCalendarStr(formatCalendarDate(pur.purchaseDate), termsMap.get(pur.vendorId) || 0);
    const daysPastDue = diffDaysCalendar(refDateStr, dueStr);
    s.openCount += 1;
    s.openPurchasesTotal = s.openPurchasesTotal.plus(bal);
    if (daysPastDue <= 0) {
      s.currentNotDue = s.currentNotDue.plus(bal);
    } else {
      s.overdueAmount = s.overdueAmount.plus(bal);
      if (daysPastDue <= 30) s.bucket0to30 = s.bucket0to30.plus(bal);
      else if (daysPastDue <= 60) s.bucket31to60 = s.bucket31to60.plus(bal);
      else if (daysPastDue <= 90) s.bucket61to90 = s.bucket61to90.plus(bal);
      else s.bucketOver90 = s.bucketOver90.plus(bal);
    }
  }

  let rows = vendors.map((v) => {
    const ledgerBal = ledgerMap.get(v.id) || new Decimal(0);
    const unalloc = unallocMap.get(v.id) || new Decimal(0);
    const pStat = purStatsMap.get(v.id) || {
      openPurchasesTotal: new Decimal(0),
      currentNotDue: new Decimal(0),
      overdueAmount: new Decimal(0),
      bucket0to30: new Decimal(0),
      bucket31to60: new Decimal(0),
      bucket61to90: new Decimal(0),
      bucketOver90: new Decimal(0),
      openCount: 0,
    };
    return {
      vendorId: v.id,
      vendorCode: v.code,
      vendorName: v.name,
      mobile: v.mobile,
      city: v.city,
      openPurchasesCount: pStat.openCount,
      openPurchasesTotal: formatMoney(pStat.openPurchasesTotal),
      unallocatedPayments: formatMoney(unalloc),
      ledgerBalance: formatMoney(ledgerBal),
      currentNotDue: formatMoney(pStat.currentNotDue),
      overdueAmount: formatMoney(pStat.overdueAmount),
      ageing: {
        days0to30: formatMoney(pStat.bucket0to30),
        days31to60: formatMoney(pStat.bucket31to60),
        days61to90: formatMoney(pStat.bucket61to90),
        daysOver90: formatMoney(pStat.bucketOver90),
      },
      _numBalance: ledgerBal,
      _numOverdue: pStat.overdueAmount,
    };
  });

  if (String(query.nonZeroOnly) !== 'false') {
    rows = rows.filter((r) => !r._numBalance.isZero() || !toDecimal(r.openPurchasesTotal).isZero());
  }
  if (String(query.overdueOnly) === 'true') {
    rows = rows.filter((r) => r._numOverdue.gt(0));
  }

  const sortField = String(query.sort || '-ledgerBalance');
  const desc = sortField.startsWith('-');
  const key = desc ? sortField.slice(1) : sortField;
  rows.sort((a, b) => {
    let cmp = 0;
    if (key === 'vendorName') cmp = a.vendorName.localeCompare(b.vendorName);
    else if (key === 'overdueAmount') cmp = a._numOverdue.comparedTo(b._numOverdue);
    else cmp = a._numBalance.comparedTo(b._numBalance);
    return desc ? -cmp : cmp;
  });

  const totals = rows.reduce(
    (acc, r) => ({
      ledgerBalance: acc.ledgerBalance.plus(r._numBalance),
      openPurchasesTotal: acc.openPurchasesTotal.plus(r.openPurchasesTotal),
      unallocatedPayments: acc.unallocatedPayments.plus(r.unallocatedPayments),
      currentNotDue: acc.currentNotDue.plus(r.currentNotDue),
      overdueAmount: acc.overdueAmount.plus(r._numOverdue),
      days0to30: acc.days0to30.plus(r.ageing.days0to30),
      days31to60: acc.days31to60.plus(r.ageing.days31to60),
      days61to90: acc.days61to90.plus(r.ageing.days61to90),
      daysOver90: acc.daysOver90.plus(r.ageing.daysOver90),
    }),
    {
      ledgerBalance: new Decimal(0),
      openPurchasesTotal: new Decimal(0),
      unallocatedPayments: new Decimal(0),
      currentNotDue: new Decimal(0),
      overdueAmount: new Decimal(0),
      days0to30: new Decimal(0),
      days31to60: new Decimal(0),
      days61to90: new Decimal(0),
      daysOver90: new Decimal(0),
    }
  );

  const paged = rows.slice(skip, skip + pageSize).map(({ _numBalance, _numOverdue, ...clean }) => clean);

  return {
    items: paged,
    total: rows.length,
    page,
    pageSize,
    asOfDate: refDateStr,
    summaryTotals: {
      ledgerBalance: formatMoney(totals.ledgerBalance),
      openPurchasesTotal: formatMoney(totals.openPurchasesTotal),
      unallocatedPayments: formatMoney(totals.unallocatedPayments),
      currentNotDue: formatMoney(totals.currentNotDue),
      overdueAmount: formatMoney(totals.overdueAmount),
      ageing: {
        days0to30: formatMoney(totals.days0to30),
        days31to60: formatMoney(totals.days31to60),
        days61to90: formatMoney(totals.days61to90),
        daysOver90: formatMoney(totals.daysOver90),
      },
    },
  };
}

module.exports = {
  getCustomerOutstanding,
  getCustomerPaymentHistory,
  getCustomerOutstandingReport,
  getVendorOutstanding,
  getVendorPaymentHistory,
  getVendorOutstandingReport,
};
