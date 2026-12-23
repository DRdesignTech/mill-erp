const { AppError } = require('../../utils/errors');
const { getSettings } = require('../settings.service');
const metrics = require('./metricsService');

// Per-user, per-parameter in-memory TTL caches (never shared across users/scopes)
const widgetCache = new Map();
const dashboardCache = new Map();
const analyticsCache = new Map();

function getCacheKey(user, key, params) {
  return `${user.id}:${user.roleCode}:${key}:${params.from}:${params.to}:${params.asOn}`;
}

function invalidateDashboardCache(userId = null) {
  if (!userId) {
    widgetCache.clear();
    dashboardCache.clear();
    analyticsCache.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const cache of [widgetCache, dashboardCache, analyticsCache]) {
    for (const k of cache.keys()) {
      if (k.startsWith(prefix)) cache.delete(k);
    }
  }
}

const ROLE_WIDGETS = {
  OW: [
    'totalPurchases', 'totalSales', 'todayPurchases', 'todaySales',
    'customerOutstanding', 'upcomingSalesAmount', 'dueSalesAmount', 'vendorOutstanding',
    'todayCash', 'todayBank',
    'totalStock', 'lowStockCount', 'pendingPickups', 'pendingPurchaseApprovals',
    'myPendingApprovals', 'importsNeedingReview', 'unreconciledBankItems',
  ],
  AC: [
    'totalPurchases', 'totalSales', 'customerOutstanding', 'upcomingSalesAmount', 'dueSalesAmount',
    'vendorOutstanding', 'todayCash', 'todayBank', 'pendingPurchaseApprovals',
    'myPendingApprovals', 'unreconciledBankItems', 'totalStock',
  ],
  PM: [
    'totalPurchases', 'todayPurchases', 'vendorOutstanding',
    'pendingPurchaseApprovals', 'myPendingApprovals', 'pendingPickups',
    'importsNeedingReview', 'totalStock', 'lowStockCount',
  ],
  PE: ['totalPurchases', 'todayPurchases', 'pendingPickups', 'importsNeedingReview'],
  SM: ['totalStock', 'lowStockCount', 'pendingPickups', 'myPendingApprovals'],
  SE: ['totalSales', 'todaySales', 'customerOutstanding', 'upcomingSalesAmount', 'dueSalesAmount', 'totalStock'],
};

const WIDGET_LABELS = {
  totalPurchases: 'Total Purchases',
  totalSales: 'Total Sales',
  todayPurchases: "Today's Purchases",
  todaySales: "Today's Sales",
  customerOutstanding: 'Customer Outstanding',
  upcomingSalesAmount: 'Upcoming Payment',
  dueSalesAmount: 'Due Amount (Overdue)',
  vendorOutstanding: 'Vendor Payable',
  todayCash: "Today's Cash Flow",
  todayBank: "Today's Bank Flow",
  totalStock: 'Available Stock (KG)',
  lowStockCount: 'Low-Stock Alerts',
  pendingPickups: 'Pending Pickups',
  pendingPurchaseApprovals: 'Purchase Approvals Pending',
  myPendingApprovals: 'My Pending Approvals',
  importsNeedingReview: 'Imports Needing Review',
  unreconciledBankItems: 'Unreconciled Bank Rows',
};

async function computeWidget(key, user, bounds, shared = null) {
  const isOwnPurchases = user.roleCode === 'PE';
  const isOwnSales = user.roleCode === 'SE';

  const getCashBank = () => {
    if (shared) {
      if (!shared.cashBank) shared.cashBank = metrics.getCashAndBankToday({ todayStr: bounds.todayStr });
      return shared.cashBank;
    }
    return metrics.getCashAndBankToday({ todayStr: bounds.todayStr });
  };
  const getStock = () => {
    if (shared) {
      if (!shared.stock) shared.stock = metrics.getTotalStock();
      return shared.stock;
    }
    return metrics.getTotalStock();
  };
  const getApprovals = () => {
    if (shared) {
      if (!shared.approvals) shared.approvals = metrics.getPendingApprovals({ user });
      return shared.approvals;
    }
    return metrics.getPendingApprovals({ user });
  };

  switch (key) {
    case 'totalPurchases':
      return metrics.getTotalPurchases({ from: bounds.from, to: bounds.to, ownerUserId: isOwnPurchases ? user.id : null });
    case 'todayPurchases':
      return metrics.getTotalPurchases({ from: bounds.todayStr, to: bounds.todayStr, ownerUserId: isOwnPurchases ? user.id : null });
    case 'totalSales':
      return metrics.getTotalSales({ from: bounds.from, to: bounds.to, ownerUserId: isOwnSales ? user.id : null });
    case 'todaySales':
      return metrics.getTotalSales({ from: bounds.todayStr, to: bounds.todayStr, ownerUserId: isOwnSales ? user.id : null });
    case 'customerOutstanding': {
      if (shared) {
        if (!shared.customerOutstanding) {
          shared.customerOutstanding = metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null });
        }
        return shared.customerOutstanding;
      }
      return metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null });
    }
    case 'upcomingSalesAmount': {
      const cust = shared
        ? (shared.customerOutstanding ||= metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null }))
        : metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null });
      const data = await cust;
      return {
        value: data.upcomingAmount,
        count: data.upcomingCount,
        unit: 'INR',
        definition: 'Unpaid balance on approved sales invoices whose due date has not passed yet (not added to profit until received).',
        drilldown: { reportKey: 'outstanding', filters: { partyType: 'CUSTOMER', asOn: bounds.asOn } },
      };
    }
    case 'dueSalesAmount': {
      const cust = shared
        ? (shared.customerOutstanding ||= metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null }))
        : metrics.getCustomerOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnSales ? user.id : null });
      const data = await cust;
      return {
        value: data.overdueAmount,
        count: data.overdueCount,
        unit: 'INR',
        definition: 'Unpaid balance on approved sales invoices past their due date (not added to profit until received).',
        drilldown: { reportKey: 'outstanding', filters: { partyType: 'CUSTOMER', asOn: bounds.asOn } },
      };
    }
    case 'vendorOutstanding':
      return metrics.getVendorOutstanding({ asOn: bounds.asOn, ownerUserId: isOwnPurchases ? user.id : null });
    case 'todayCash': {
      const cb = await getCashBank();
      return cb.todayCash;
    }
    case 'todayBank': {
      const cb = await getCashBank();
      return cb.todayBank;
    }
    case 'totalStock': {
      const st = await getStock();
      return st.totalStock;
    }
    case 'lowStockCount': {
      const st = await getStock();
      return st.lowStockCount;
    }
    case 'pendingPickups':
      return metrics.getPendingPickups({ ownerUserId: isOwnPurchases ? user.id : null, todayStr: bounds.todayStr });
    case 'pendingPurchaseApprovals': {
      const ap = await getApprovals();
      return ap.pendingPurchaseApprovals;
    }
    case 'myPendingApprovals': {
      const ap = await getApprovals();
      return ap.myPendingApprovals;
    }
    case 'importsNeedingReview':
      return metrics.getImportsNeedingReview({ ownerUserId: isOwnPurchases ? user.id : null });
    case 'unreconciledBankItems':
      return metrics.getUnreconciledBankItems();
    default:
      throw new AppError('NOT_FOUND', `Unknown dashboard widget "${key}"`);
  }
}

async function resolveTtlMs() {
  const settings = await getSettings();
  return Number(settings.dashboard?.cacheSeconds ?? 30) * 1000;
}

async function getWidget(key, user, query = {}, options = {}) {
  const allowedKeys = ROLE_WIDGETS[user.roleCode] || [];
  if (!allowedKeys.includes(key)) {
    throw new AppError('FORBIDDEN', `Widget "${key}" is not accessible for role ${user.roleCode}`);
  }

  const bounds = options.bounds || (await metrics.resolvePeriodBounds(query));
  const ttlMs = options.ttlMs !== undefined ? options.ttlMs : await resolveTtlMs();
  const cacheKey = getCacheKey(user, key, bounds);

  if (ttlMs > 0) {
    const cached = widgetCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }
  }

  const data = await computeWidget(key, user, bounds, options.shared || null);
  const payload = {
    key,
    label: WIDGET_LABELS[key] || key,
    asOf: new Date().toISOString(),
    period: { from: bounds.from, to: bounds.to, asOn: bounds.asOn },
    ...data,
  };

  if (ttlMs > 0) {
    widgetCache.set(cacheKey, { payload, expiresAt: Date.now() + ttlMs });
  }
  return payload;
}

async function getDashboard(user, query = {}) {
  const allowedKeys = ROLE_WIDGETS[user.roleCode] || [];
  const [bounds, ttlMs] = await Promise.all([
    metrics.resolvePeriodBounds(query),
    resolveTtlMs(),
  ]);

  const cacheKey = getCacheKey(user, '__DASHBOARD__', bounds);
  if (ttlMs > 0) {
    const cached = dashboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }
  }

  // Share expensive paired queries (cash/bank, stock/lowStock, approvals) across widgets
  const shared = {};
  const widgets = await Promise.all(
    allowedKeys.map((key) => getWidget(key, user, bounds, { bounds, ttlMs, shared }))
  );

  const payload = {
    roleCode: user.roleCode,
    period: { from: bounds.from, to: bounds.to, asOn: bounds.asOn, today: bounds.todayStr },
    asOf: new Date().toISOString(),
    widgets,
  };

  if (ttlMs > 0) {
    dashboardCache.set(cacheKey, { payload, expiresAt: Date.now() + ttlMs });
  }
  return payload;
}

async function getAnalytics(user, query = {}) {
  const [bounds, ttlMs] = await Promise.all([
    metrics.resolvePeriodBounds(query),
    resolveTtlMs(),
  ]);

  const cacheKey = getCacheKey(user, '__ANALYTICS__', bounds);
  if (ttlMs > 0) {
    const cached = analyticsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.payload;
    }
  }

  const roleCode = user.roleCode;
  const isOwnerOrAcc = roleCode === 'OW' || roleCode === 'AC';
  const isSales = roleCode === 'SE';
  const isPurchase = roleCode === 'PM' || roleCode === 'PE';

  const [salesPurchaseTrend, monthlyIncomeExpense, collectionsTrend, topCustomers, topVendors, topProducts] = await Promise.all([
    metrics.getSalesPurchaseTrend({ fyStartYear: bounds.fyStartYear, ownerUserId: user.id, roleCode }),
    isOwnerOrAcc ? metrics.getMonthlyIncomeExpense({ fyStartYear: bounds.fyStartYear }) : [],
    isOwnerOrAcc ? metrics.getCollectionsTrend({ fyStartYear: bounds.fyStartYear }) : [],
    isOwnerOrAcc || isSales ? metrics.getTopCustomersByOutstanding({ asOn: bounds.asOn, limit: 5, ownerUserId: isSales ? user.id : null }) : [],
    isOwnerOrAcc || isPurchase ? metrics.getTopVendorsByPayable({ asOn: bounds.asOn, limit: 5, ownerUserId: roleCode === 'PE' ? user.id : null }) : [],
    isOwnerOrAcc || isSales ? metrics.getTopProductsBySales({ from: bounds.from, to: bounds.to, limit: 5, ownerUserId: isSales ? user.id : null }) : [],
  ]);

  const payload = {
    period: { from: bounds.from, to: bounds.to, asOn: bounds.asOn, fyStartYear: bounds.fyStartYear },
    asOf: new Date().toISOString(),
    salesPurchaseTrend,
    monthlyIncomeExpense,
    collectionsTrend,
    topCustomers,
    topVendors,
    topProducts,
  };

  if (ttlMs > 0) {
    analyticsCache.set(cacheKey, { payload, expiresAt: Date.now() + ttlMs });
  }
  return payload;
}

module.exports = {
  ROLE_WIDGETS,
  WIDGET_LABELS,
  getWidget,
  getDashboard,
  getAnalytics,
  invalidateDashboardCache,
};
