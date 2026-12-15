import { apiRequest, buildQueryString, simulateApi, generateId } from '@/services/apiClient';
import { API_ENDPOINTS } from '@/services/apiEndpoints';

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

  // ---- Financial Years & Period Lock ----
  listFinancialYears: () =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.FINANCIAL_YEARS, { method: 'GET' }),

  createFinancialYear: (payload = {}) =>
    apiRequest(API_ENDPOINTS.ACCOUNTING.FINANCIAL_YEARS, {
      method: 'POST',
      body: payload,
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
    const res = await apiRequest(
      `${API_ENDPOINTS.ACCOUNTING.REPORTS_PARTY_STATEMENT}${buildQueryString(params)}`,
      { method: 'GET', returnMeta: true }
    );
    return { report: res.data, meta: res.meta };
  },

  getTrialBalanceReport: (params = {}) =>
    apiRequest(`${API_ENDPOINTS.ACCOUNTING.REPORTS_TRIAL_BALANCE}${buildQueryString(params)}`, {
      method: 'GET',
    }),

  // ---- M2+ Placeholder (Bank Statements Reconciliation reserved for M7) ----
  uploadBankStatement: (stmt) =>
    simulateApi(() => ({
      ...stmt,
      id: stmt.id || generateId('stmt'),
      uploadedAt: new Date().toISOString(),
    }), 350),
};
