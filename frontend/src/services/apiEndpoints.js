const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || '';

export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

export const API_ENDPOINTS = {
  AUTH: {
    LOGIN: '/auth/login',
    REFRESH: '/auth/refresh',
    LOGOUT: '/auth/logout',
    FORGOT_PASSWORD: '/auth/forgot-password',
    VERIFY_RESET_OTP: '/auth/verify-reset-otp',
    RESET_PASSWORD: '/auth/reset-password',
    CHANGE_PASSWORD: '/auth/change-password',
    ME: '/me',
  },
  HEALTH: '/health',
  HEALTH_READY: '/health/ready',
  USERS: '/users',
  ROLES: '/roles',
  PERMISSIONS: '/permissions',
  ACTIVITY: '/activity',
  FILES: '/files',
  SETTINGS: '/settings',
  VENDOR_TYPES: '/vendor-types',
  PRODUCT_CATEGORIES: '/product-categories',
  PRODUCTS: '/products',
  WAREHOUSES: '/warehouses',
  COMPANY_BANKS: '/company-bank-accounts',
  PARTIES: '/parties',
  PARTY_IMPORT: '/parties/import',
  LOOKUPS: {
    PARTIES: '/lookups/parties',
    PRODUCTS: '/lookups/products',
    WAREHOUSES: '/lookups/warehouses',
    VENDOR_TYPES: '/lookups/vendor-types',
  },
};
