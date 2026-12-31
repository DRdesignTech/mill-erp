import { apiRequest, apiDownload, buildQueryString } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';
import { getTodayIstIso } from '@/utils/validators';

function getCurrentIndianFyRange() {
  const today = getTodayIstIso();
  const [yearStr, monthStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const fyStartYear = month >= 4 ? year : year - 1;
  return {
    from: `${fyStartYear}-04-01`,
    to: today,
  };
}

export function rupeesStringToPaise(val) {
  if (val === null || val === undefined || val === '') return 0;
  const num = Number(val);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export const accountingService = {
  // ---- Chart of Accounts ----
  listAccountGroups: () =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.GROUPS, { method: 'GET' }),

  async listAccounts(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.ACCOUNTING.ACCOUNTS}${buildQueryString({ pageSize: 100, ...params })}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta };
  },

  getAccount: (id) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.ACCOUNTS}/${id}`, { method: 'GET' }),

  createAccount: (payload) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.ACCOUNTS, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `acc-create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  updateAccount: (id, payload) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.ACCOUNTS}/${id}`, {
      method: 'PATCH',
      body: payload,
    }),

  async saveAccount(account) {
    if (account.id && /^[0-9a-f-]{36}$/i.test(account.id)) {
      return accountingService.updateAccount(account.id, account);
    }
    return accountingService.createAccount(account);
  },

  // ---- Financial Years, Period Lock & Year Closing (M7) ----
  listFinancialYears: () =>
    apiRequest(API_ENDPOINTS.FINANCIAL_YEARS, { method: 'GET' }),

  createFinancialYear: (payload = {}) =>
    apiRequest(API_ENDPOINTS.FINANCIAL_YEARS, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `fy-create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  closeFinancialYear: (id, payload = {}) =>
    apiRequest(`${API_ENDPOINTS.FINANCIAL_YEARS}/${id}/close`, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `fy-close-${id}-${Date.now()}`,
      },
    }),

  reopenFinancialYear: (id, reason) =>
    apiRequest(`${API_ENDPOINTS.FINANCIAL_YEARS}/${id}/reopen`, {
      method: 'POST',
      body: { reason },
      headers: {
        'Idempotency-Key': `fy-reopen-${id}-${Date.now()}`,
      },
    }),

  getAccountingSettings: () =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.SETTINGS, { method: 'GET' }),

  updateLockDate: (lockDate) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.LOCK_DATE, {
      method: 'PUT',
      body: { lockDate: lockDate || null },
    }),

  // ---- Manual Journal, Contra & Reversals ----
  createJournalEntry: (payload) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.JOURNAL_ENTRIES, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `jrn-create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  async listJournalEntries(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.ACCOUNTING.JOURNAL_ENTRIES}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta };
  },

  getJournalEntry: (id) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.JOURNAL_ENTRIES}/${id}`, { method: 'GET' }),

  reverseJournalEntry: (id, { reversalDate, reason }) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.JOURNAL_ENTRIES}/${id}/reverse`, {
      method: 'POST',
      body: { reversalDate, reason },
    }),

  // ---- Opening Balances ----
  previewOpeningBalances: (payload = {}) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.OPENING_PREVIEW, {
      method: 'POST',
      body: payload,
    }),

  postOpeningBalances: (payload = {}) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.OPENING_POST, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `opn-post-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  // ---- Accounting Reports ----
  async getAccountLedgerReport(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.ACCOUNTING.REPORTS_LEDGER}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  async getPartyStatementReport(params = {}) {
    const defaultRange = getCurrentIndianFyRange();
    const queryParams = {
      ...params,
      from: params.from || defaultRange.from,
      to: params.to || defaultRange.to,
    };
    const res = await apiRequest(
      `${API_ENDPOINTS.ACCOUNTING.REPORTS_PARTY_STATEMENT}${buildQueryString(queryParams)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  async getPartyStatement(params = {}) {
    const { report } = await accountingService.getPartyStatementReport(params);
    return report;
  },

  getTrialBalanceReport: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.REPORTS_TRIAL_BALANCE}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  // ---- M7 Books ----
  async getDayBook(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BOOKS.DAY_BOOK}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  async getCashBook(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BOOKS.CASH_BOOK}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  async getBankBook(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BOOKS.BANK_BOOK}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  getGeneralLedger: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.BOOKS.GENERAL_LEDGER}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  async getAccountStatement(accountId, params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.BOOKS.ACCOUNT_STATEMENT(accountId)}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  // ---- M7 Stock Valuation ----
  suggestStockValuation: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.STOCK_VALUATION.SUGGEST}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  async listStockValuations(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.STOCK_VALUATION.ROOT}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { items: res.data || [], meta: res.meta };
  },

  getStockValuationById: (id) =>
    apiRequest(`${API_ENDPOINTS.STOCK_VALUATION.ROOT}/${id}`, { method: 'GET' }),

  createStockValuation: (payload) =>
    apiRequest(API_ENDPOINTS.STOCK_VALUATION.ROOT, {
      method: 'POST',
      body: payload,
      headers: {
        'Idempotency-Key': `stk-val-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
    }),

  // ---- M7 Financial Statements ----
  getProfitAndLoss: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.REPORTS.PROFIT_AND_LOSS}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  async getProfitAndLossDrilldown(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.REPORTS.PROFIT_AND_LOSS_DRILLDOWN}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  getBalanceSheet: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.REPORTS.BALANCE_SHEET}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  // ---- M7 GST Registers & Summary ----
  async getGstSalesRegister(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.GST.SALES_REGISTER}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  async getGstPurchaseRegister(params = {}) {
    const res = await apiRequest(
      `${API_ENDPOINTS.GST.PURCHASE_REGISTER}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  getGstHsnSummary: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.GST.HSN_SUMMARY}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  getGstSummary: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.GST.SUMMARY}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  downloadFullAccountsPackPdf: ({ from, to } = {}) =>
    apiDownload(
      `/accounting/reports/full-pack/pdf${buildQueryString({ from, to })}`,
      `Accounts-Report-${from || 'FY'}-to-${to || 'today'}.pdf`
    ),

  downloadFullAccountsPackExcel: ({ from, to } = {}) =>
    apiDownload(
      `/accounting/reports/full-pack/excel${buildQueryString({ from, to })}`,
      `Accounts-Report-${from || 'FY'}-to-${to || 'today'}.xlsx`
    ),
};
