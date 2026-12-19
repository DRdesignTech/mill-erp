const { formatMoney } = require('../../utils/money');
const { AppError } = require('../../utils/errors');

/**
 * Formats a decimal/money value with Indian digit grouping (e.g. 1,23,456.50).
 */
function formatIndianNumber(val, decimals = 2) {
  const numStr = decimals === 2 ? formatMoney(val || 0) : Number(val || 0).toFixed(decimals);
  const neg = numStr.startsWith('-');
  const abs = neg ? numStr.slice(1) : numStr;
  const [intPart, decPart] = abs.split('.');
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `${neg ? '-' : ''}${grouped}${decPart !== undefined ? `.${decPart}` : ''}`;
}

function formatIndianCurrency(val) {
  return `Rs. ${formatIndianNumber(val, 2)}`;
}

/**
 * Formula injection guard for Excel and CSV exports.
 * Any text cell beginning with =, +, -, @, tab or CR is prefixed with an apostrophe.
 */
function sanitizeSpreadsheetCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function csvEscapeCell(value) {
  const safe = sanitizeSpreadsheetCell(value);
  if (safe === '') return '';
  const str = safe instanceof Date ? safe.toISOString().slice(0, 10) : String(safe);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildSafeFileName(reportKey, from, to, ext) {
  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const cleanKey = String(reportKey || 'report').replace(/[^a-zA-Z0-9-]/g, '-');
  const cleanFrom = String(from || 'all').replace(/[^a-zA-Z0-9-]/g, '');
  const cleanTo = String(to || 'all').replace(/[^a-zA-Z0-9-]/g, '');
  const cleanExt = String(ext || 'csv').replace(/[^a-zA-Z0-9]/g, '');
  return `${cleanKey}-${cleanFrom}-to-${cleanTo}-${ts}.${cleanExt}`;
}

function validateDateRange(from, to, maxRangeDays = 800) {
  if (!from || !to) return;
  const fromDt = new Date(`${from}T00:00:00.000Z`);
  const toDt = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(fromDt.getTime()) || Number.isNaN(toDt.getTime())) {
    throw new AppError('VALIDATION_ERROR', 'Invalid date format; expected YYYY-MM-DD');
  }
  if (fromDt > toDt) {
    throw new AppError('VALIDATION_ERROR', 'from date cannot be after to date');
  }
  const diffDays = Math.ceil((toDt.getTime() - fromDt.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays > maxRangeDays) {
    throw new AppError('REPORT_RANGE_TOO_LARGE', `Date range (${diffDays} days) exceeds max allowed ${maxRangeDays} days.`);
  }
}

module.exports = {
  formatIndianNumber,
  formatIndianCurrency,
  sanitizeSpreadsheetCell,
  csvEscapeCell,
  buildSafeFileName,
  validateDateRange,
};
