import { format, parseISO, isValid } from 'date-fns';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const intFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

/** Convert rupees float/number to integer paise */
export function toPaise(rupees) {
  const num = Number(rupees);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

/** Convert integer paise to rupees number */
export function toRupees(paise) {
  const num = Number(paise);
  if (!Number.isFinite(num)) return 0;
  return num / 100;
}

/** Format paise as Indian Rupees with 2 decimals: ₹12,34,567.00 */
export function formatINR(paise, withSymbol = true) {
  const num = Number(paise) || 0;
  const abs = Math.abs(num) / 100;
  const formatted = inrFormatter.format(abs);
  const sign = num < 0 ? '-' : '';
  return `${sign}${withSymbol ? '₹' : ''}${formatted}`;
}

/** Format rupees value directly as INR */
export function formatRupees(rupees, withSymbol = true) {
  return formatINR(toPaise(rupees), withSymbol);
}

/** Compact Indian notation (Lakh / Crore) for dashboard cards */
export function formatCompactINR(paise) {
  const num = Number(paise) || 0;
  const sign = num < 0 ? '-' : '';
  const rupees = Math.abs(num) / 100;
  if (rupees >= 10000000) {
    return `${sign}₹${(rupees / 10000000).toFixed(2)} Cr`;
  }
  if (rupees >= 100000) {
    return `${sign}₹${(rupees / 100000).toFixed(2)} L`;
  }
  if (rupees >= 1000) {
    return `${sign}₹${intFormatter.format(Math.round(rupees))}`;
  }
  return `${sign}₹${inrFormatter.format(rupees)}`;
}

/** Format weight to 3 decimals with unit */
export function formatWeight(value, unit = 'KG') {
  const num = Number(value) || 0;
  return `${num.toFixed(3)} ${unit}`;
}

/** Format quantity with unit */
export function formatQty(value, unit = 'Quintal') {
  const num = Number(value) || 0;
  const decimals = unit === 'KG' || unit === 'Quintal' || unit === 'Ton' ? 3 : 0;
  return `${num.toFixed(decimals)} ${unit}`;
}

/** Convert any supported unit to KG */
export function convertToKg(qty, unit, bagWeightKg = 50) {
  const n = Number(qty) || 0;
  switch (unit) {
    case 'Quintal':
      return Math.round(n * 100 * 1000) / 1000;
    case 'Ton':
      return Math.round(n * 1000 * 1000) / 1000;
    case 'Bags':
      return Math.round(n * bagWeightKg * 1000) / 1000;
    case 'KG':
    default:
      return Math.round(n * 1000) / 1000;
  }
}

/** Convert KG to target unit */
export function convertFromKg(kg, unit, bagWeightKg = 50) {
  const n = Number(kg) || 0;
  switch (unit) {
    case 'Quintal':
      return n / 100;
    case 'Ton':
      return n / 1000;
    case 'Bags':
      return n / (bagWeightKg || 50);
    case 'KG':
    default:
      return n;
  }
}

/** Format ISO date (YYYY-MM-DD or ISO timestamp) to DD-MM-YYYY */
export function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    const d = typeof dateStr === 'string' ? parseISO(dateStr) : new Date(dateStr);
    if (!isValid(d)) return String(dateStr);
    return format(d, 'dd-MM-yyyy');
  } catch {
    return String(dateStr);
  }
}

/** Format ISO timestamp to DD-MM-YYYY HH:mm IST */
export function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  try {
    const d = typeof dateStr === 'string' ? parseISO(dateStr) : new Date(dateStr);
    if (!isValid(d)) return String(dateStr);
    return `${format(d, 'dd-MM-yyyy HH:mm')} IST`;
  } catch {
    return String(dateStr);
  }
}

/** Mask sensitive account number or PAN */
export function maskSensitive(value, visibleEnd = 4) {
  if (!value) return '—';
  const str = String(value);
  if (str.length <= visibleEnd) return str;
  return `${'•'.repeat(Math.max(4, str.length - visibleEnd))}${str.slice(-visibleEnd)}`;
}

/** Format file size */
export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/** Generate voucher number from series and sequence */
export function formatVoucherNumber(prefix, seq) {
  return `${prefix}${String(seq).padStart(4, '0')}`;
}
