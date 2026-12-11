const env = require('./env');

const REFRESH_COOKIE_NAME = 'mill_erp_refresh';

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' ? true : env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
}

module.exports = {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
};
