import { configureStore, combineReducers } from '@reduxjs/toolkit';
import authReducer from '@/store/slices/authSlice';
import adminReducer from '@/store/slices/adminSlice';
import mastersReducer from '@/store/slices/mastersSlice';
import purchasesReducer from '@/store/slices/purchasesSlice';
import pickupsReducer from '@/store/slices/pickupsSlice';
import inventoryReducer from '@/store/slices/inventorySlice';
import salesFinanceReducer from '@/store/slices/salesFinanceSlice';
import accountingReducer from '@/store/slices/accountingSlice';
import approvalsReducer from '@/store/slices/approvalsSlice';
import purchaseImportsReducer from '@/store/slices/purchaseImportsSlice';
import { getStoredSession, setStoredSession, clearStoredSession } from '@/services/apiClient';

const STORAGE_KEY = 'mill_erp_state_v1';

const rootReducer = combineReducers({
  auth: authReducer,
  admin: adminReducer,
  masters: mastersReducer,
  purchases: purchasesReducer,
  pickups: pickupsReducer,
  inventory: inventoryReducer,
  salesFinance: salesFinanceReducer,
  accounting: accountingReducer,
  approvals: approvalsReducer,
  purchaseImports: purchaseImportsReducer,
});

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const sessionAuth = getStoredSession();

    if (!raw) {
      if (!sessionAuth?.currentUser || !sessionAuth?.accessToken) return undefined;
      return {
        auth: {
          currentUser: sessionAuth.currentUser,
          accessToken: sessionAuth.accessToken,
          permissions: sessionAuth.permissions || [],
          sessionExpired: false,
          themeByUser: {},
          guestTheme: 'light',
          loading: false,
          forgotLoading: false,
          resetLoading: false,
          changePasswordLoading: false,
          error: null,
          errorFields: [],
        },
      };
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return undefined;
    // Never persist transient toasts or loading spinners
    if (parsed.admin) {
      parsed.admin.toasts = [];
      parsed.admin.users = Array.isArray(parsed.admin.users) ? parsed.admin.users : [];
      parsed.admin.roles = Array.isArray(parsed.admin.roles) ? parsed.admin.roles : [];
      parsed.admin.permissionsList = Array.isArray(parsed.admin.permissionsList) ? parsed.admin.permissionsList : [];
      parsed.admin.activityLogs = Array.isArray(parsed.admin.activityLogs) ? parsed.admin.activityLogs : [];
      if (parsed.admin.companySettings && !parsed.admin.companySettings.company) {
        parsed.admin.companySettings = null;
      }
    }
    if (parsed.masters) {
      parsed.masters.vendorTypes = Array.isArray(parsed.masters.vendorTypes) ? parsed.masters.vendorTypes : [];
      parsed.masters.categoryItems = Array.isArray(parsed.masters.categoryItems) ? parsed.masters.categoryItems : [];
    }
    if (parsed.accounting) {
      const isUuid = (x) => /^[0-9a-f-]{36}$/i.test(x?.id || '');
      parsed.accounting.accounts = (Array.isArray(parsed.accounting.accounts) ? parsed.accounting.accounts : []).filter(isUuid);
      parsed.accounting.journalVouchers = (Array.isArray(parsed.accounting.journalVouchers) ? parsed.accounting.journalVouchers : []).filter(isUuid);
      parsed.accounting.bankStatements = (Array.isArray(parsed.accounting.bankStatements) ? parsed.accounting.bankStatements : []).filter(isUuid);
      parsed.accounting.accountGroups = Array.isArray(parsed.accounting.accountGroups) ? parsed.accounting.accountGroups : [];
      parsed.accounting.ledgerAccounts = Array.isArray(parsed.accounting.ledgerAccounts) ? parsed.accounting.ledgerAccounts : [];
      parsed.accounting.financialYears = Array.isArray(parsed.accounting.financialYears) ? parsed.accounting.financialYears : [];
      parsed.accounting.journalEntries = Array.isArray(parsed.accounting.journalEntries) ? parsed.accounting.journalEntries : [];
      parsed.accounting.journalMeta = parsed.accounting.journalMeta || { page: 1, pageSize: 25, total: 0 };
      parsed.accounting.ledgerReportMeta = parsed.accounting.ledgerReportMeta || { page: 1, pageSize: 50, total: 0 };
      parsed.accounting.loading = false;
      parsed.accounting.reportsLoading = false;
    }
    if (parsed.salesFinance) {
      const isUuid = (x) => /^[0-9a-f-]{36}$/i.test(x?.id || '');
      parsed.salesFinance.invoices = (Array.isArray(parsed.salesFinance.invoices) ? parsed.salesFinance.invoices : []).filter(isUuid);
      parsed.salesFinance.receipts = (Array.isArray(parsed.salesFinance.receipts) ? parsed.salesFinance.receipts : []).filter(isUuid);
      parsed.salesFinance.payments = (Array.isArray(parsed.salesFinance.payments) ? parsed.salesFinance.payments : []).filter(isUuid);
      parsed.salesFinance.expenses = (Array.isArray(parsed.salesFinance.expenses) ? parsed.salesFinance.expenses : []).filter(isUuid);
      parsed.salesFinance.notes = (Array.isArray(parsed.salesFinance.notes) ? parsed.salesFinance.notes : []).filter(isUuid);
      parsed.salesFinance.salesReturns = (Array.isArray(parsed.salesFinance.salesReturns) ? parsed.salesFinance.salesReturns : []).filter(isUuid);
      parsed.salesFinance.salesNotes = (Array.isArray(parsed.salesFinance.salesNotes) ? parsed.salesFinance.salesNotes : []).filter(isUuid);
      parsed.salesFinance.loading = false;
      parsed.salesFinance.saving = false;
    }
    if (parsed.purchases) {
      parsed.purchases.purchases = Array.isArray(parsed.purchases.purchases) ? parsed.purchases.purchases : [];
      parsed.purchases.purchaseReturns = Array.isArray(parsed.purchases.purchaseReturns) ? parsed.purchases.purchaseReturns : [];
      parsed.purchases.excelImports = Array.isArray(parsed.purchases.excelImports) ? parsed.purchases.excelImports : [];
      parsed.purchases.mappingTemplates = Array.isArray(parsed.purchases.mappingTemplates) ? parsed.purchases.mappingTemplates : [];
      parsed.purchases.loading = false;
      parsed.purchases.saving = false;
    }
    if (parsed.approvals) {
      parsed.approvals.inbox = Array.isArray(parsed.approvals.inbox) ? parsed.approvals.inbox : [];
      parsed.approvals.policies = Array.isArray(parsed.approvals.policies) ? parsed.approvals.policies : [];
      parsed.approvals.loading = false;
      parsed.approvals.policiesLoading = false;
      parsed.approvals.saving = false;
    }
    if (parsed.purchaseImports) {
      parsed.purchaseImports.batches = Array.isArray(parsed.purchaseImports.batches) ? parsed.purchaseImports.batches : [];
      parsed.purchaseImports.filePreview = null;
      parsed.purchaseImports.loading = false;
      parsed.purchaseImports.previewLoading = false;
      parsed.purchaseImports.uploading = false;
      parsed.purchaseImports.actionLoading = false;
    }
    if (parsed.pickups) {
      parsed.pickups.pickups = Array.isArray(parsed.pickups.pickups) ? parsed.pickups.pickups : [];
      parsed.pickups.loading = false;
      parsed.pickups.saving = false;
    }
    if (parsed.inventory) {
      parsed.inventory.stockOverview = Array.isArray(parsed.inventory.stockOverview) ? parsed.inventory.stockOverview : [];
      parsed.inventory.byWarehouse = Array.isArray(parsed.inventory.byWarehouse) ? parsed.inventory.byWarehouse : [];
      parsed.inventory.ledger = Array.isArray(parsed.inventory.ledger) ? parsed.inventory.ledger : [];
      parsed.inventory.documents = Array.isArray(parsed.inventory.documents) ? parsed.inventory.documents : [];
      parsed.inventory.thresholds = Array.isArray(parsed.inventory.thresholds) ? parsed.inventory.thresholds : [];
      parsed.inventory.alerts = Array.isArray(parsed.inventory.alerts) ? parsed.inventory.alerts : [];
      parsed.inventory.loading = false;
      parsed.inventory.saving = false;
    }
    // Restore active login session only from sessionStorage
    parsed.auth = {
      currentUser: sessionAuth?.currentUser || null,
      accessToken: sessionAuth?.accessToken || null,
      permissions: sessionAuth?.permissions || [],
      sessionExpired: false,
      themeByUser: parsed.auth?.themeByUser || {},
      guestTheme: parsed.auth?.guestTheme || 'light',
      loading: false,
      forgotLoading: false,
      resetLoading: false,
      changePasswordLoading: false,
      error: null,
      errorFields: [],
    };
    return parsed;
  } catch {
    return undefined;
  }
}

function sanitizeForStorage(state) {
  // Strip large user-uploaded dataUrls if any, keeping lightweight SVG demo thumbnails
  const receipts = (state.salesFinance?.receipts || []).map((r) => ({
    ...r,
    screenshots: (r.screenshots || []).map((s) => ({
      id: s.id,
      name: s.name,
      size: s.size,
      type: s.type,
      uploadedAt: s.uploadedAt,
      dataUrl: s.dataUrl && s.dataUrl.length < 15000 ? s.dataUrl : undefined,
      sessionOnly: s.dataUrl && s.dataUrl.length >= 15000 ? true : s.sessionOnly,
    })),
  }));

  return {
    ...state,
    auth: {
      currentUser: null,
      accessToken: null,
      permissions: [],
      sessionExpired: false,
      themeByUser: state.auth?.themeByUser || {},
      guestTheme: state.auth?.guestTheme || 'light',
      loading: false,
      forgotLoading: false,
      resetLoading: false,
      changePasswordLoading: false,
      error: null,
      errorFields: [],
    },
    admin: { ...state.admin, toasts: [] },
    salesFinance: { ...state.salesFinance, receipts },
    purchaseImports: {
      ...state.purchaseImports,
      filePreview: null,
      groups: [],
      selectedGroup: null,
    },
  };
}

export const store = configureStore({
  reducer: rootReducer,
  preloadedState: loadPersistedState(),
});

let saveTimer = null;
store.subscribe(() => {
  const { currentUser, accessToken, permissions } = store.getState().auth || {};
  if (currentUser && accessToken) {
    setStoredSession({
      currentUser,
      accessToken,
      roleCode: currentUser.roleCode,
      permissions: permissions || [],
    });
  } else {
    clearStoredSession();
  }

  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const clean = sanitizeForStorage(store.getState());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota exceeded errors gracefully
    }
  }, 300);
});
