import { configureStore, combineReducers } from '@reduxjs/toolkit';
import authReducer from '@/store/slices/authSlice';
import adminReducer from '@/store/slices/adminSlice';
import mastersReducer from '@/store/slices/mastersSlice';
import purchasesReducer from '@/store/slices/purchasesSlice';
import pickupsReducer from '@/store/slices/pickupsSlice';
import inventoryReducer from '@/store/slices/inventorySlice';
import salesFinanceReducer from '@/store/slices/salesFinanceSlice';
import accountingReducer from '@/store/slices/accountingSlice';

const STORAGE_KEY = 'mill_erp_state_v1';
const SESSION_AUTH_KEY = 'mill_erp_session_v1';

const rootReducer = combineReducers({
  auth: authReducer,
  admin: adminReducer,
  masters: mastersReducer,
  purchases: purchasesReducer,
  pickups: pickupsReducer,
  inventory: inventoryReducer,
  salesFinance: salesFinanceReducer,
  accounting: accountingReducer,
});

function loadSessionAuth() {
  try {
    const raw = sessionStorage.getItem(SESSION_AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const sessionAuth = loadSessionAuth();

    if (!raw) {
      if (!sessionAuth?.currentUser) return undefined;
      return {
        auth: {
          currentUser: sessionAuth.currentUser,
          sessionToken: sessionAuth.sessionToken || null,
          sessionExpired: false,
          themeByUser: {},
          guestTheme: 'light',
          loading: false,
          error: null,
        },
      };
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return undefined;
    // Never persist transient toasts or loading spinners
    if (parsed.admin) {
      parsed.admin.toasts = [];
      if (parsed.admin.companySettings?.companyName === 'Demo Rice & Pulses Mill') {
        parsed.admin.companySettings.companyName = 'Julfkar Rice & Pulses Mill';
      }
      if (parsed.admin.companySettings?.legalName === 'Demo Agro Milling Industries Pvt. Ltd.') {
        parsed.admin.companySettings.legalName = 'Julfkar Agro Milling Industries Pvt. Ltd.';
      }
    }
    // Restore active login session only from sessionStorage so opening the app lands on /login
    parsed.auth = {
      currentUser: sessionAuth?.currentUser || null,
      sessionToken: sessionAuth?.sessionToken || null,
      sessionExpired: false,
      themeByUser: parsed.auth?.themeByUser || {},
      guestTheme: parsed.auth?.guestTheme || 'light',
      loading: false,
      error: null,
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
      sessionToken: null,
      sessionExpired: false,
      themeByUser: state.auth?.themeByUser || {},
      guestTheme: state.auth?.guestTheme || 'light',
      loading: false,
      error: null,
    },
    admin: { ...state.admin, toasts: [] },
    salesFinance: { ...state.salesFinance, receipts },
  };
}

export const store = configureStore({
  reducer: rootReducer,
  preloadedState: loadPersistedState(),
});

let saveTimer = null;
store.subscribe(() => {
  const { currentUser, sessionToken } = store.getState().auth || {};
  try {
    if (currentUser) {
      sessionStorage.setItem(SESSION_AUTH_KEY, JSON.stringify({ currentUser, sessionToken }));
    } else {
      sessionStorage.removeItem(SESSION_AUTH_KEY);
    }
  } catch {
    // Ignore sessionStorage errors gracefully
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
