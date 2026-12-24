export const REGEX = {
  GSTIN: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
  PAN: /^[A-Z]{5}\d{4}[A-Z]$/,
  MOBILE: /^[6-9]\d{9}$/,
  IFSC: /^[A-Z]{4}0[A-Z0-9]{6}$/,
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
};

export function isValidGSTIN(val) {
  if (!val) return true; // optional unless required by form
  return REGEX.GSTIN.test(String(val).trim().toUpperCase());
}

export function isValidPAN(val) {
  if (!val) return true;
  return REGEX.PAN.test(String(val).trim().toUpperCase());
}

export function isValidMobile(val) {
  if (!val) return false;
  return REGEX.MOBILE.test(String(val).trim());
}

export function isValidIFSC(val) {
  if (!val) return true;
  return REGEX.IFSC.test(String(val).trim().toUpperCase());
}

export function getTodayIstIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isNotFutureDate(dateStr, todayIso = getTodayIstIso()) {
  if (!dateStr) return false;
  return String(dateStr).slice(0, 10) <= todayIso;
}

export function sanitizeRefString(val) {
  return String(val ?? '').trim();
}

export function getStateCodeFromGSTIN(gstin) {
  if (!gstin || String(gstin).length < 2) return null;
  return String(gstin).slice(0, 2);
}

/**
 * Validate a single Excel import row and return cell-level errors and status.
 */
export function validateImportRow(row, existingDuplicates = [], vendors = [], products = []) {
  const errors = {};
  if (!row.purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(row.purchaseDate)) {
    errors.purchaseDate = 'Invalid date format (expected YYYY-MM-DD)';
  }
  if (!row.vendorName || !row.vendorName.trim()) {
    errors.vendorName = 'Vendor name is required';
  } else if (vendors.length > 0 && !vendors.some((v) => v.name.toLowerCase() === row.vendorName.trim().toLowerCase())) {
    errors.vendorName = 'Vendor not matched in master list';
  }
  if (!row.productName || !row.productName.trim()) {
    errors.productName = 'Product / variety is required';
  } else if (products.length > 0 && !products.some((p) => p.name.toLowerCase() === row.productName.trim().toLowerCase())) {
    errors.productName = 'Product not matched in master catalog';
  }
  const qty = Number(row.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    errors.quantity = 'Quantity must be greater than 0';
  }
  const rate = Number(row.rate);
  if (!Number.isFinite(rate) || rate <= 0) {
    errors.rate = 'Rate must be greater than 0';
  }
  const totalAmount = Number(row.totalAmount);
  const expectedTotal = Math.round((qty || 0) * (rate || 0) * 100) / 100;
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    errors.totalAmount = 'Total amount must be greater than 0';
  } else if (Number.isFinite(qty) && Number.isFinite(rate) && Math.abs(totalAmount - expectedTotal) > 5) {
    errors.totalAmount = `Calculation mismatch: expected ₹${expectedTotal.toFixed(2)}`;
  }

  const charges =
    (Number(row.commission) || 0) +
    (Number(row.transportation) || 0) +
    (Number(row.otherExpenses) || 0);
  const netAmount = Number(row.netAmount);
  const expectedNet = Math.round(((totalAmount || 0) + charges) * 100) / 100;
  if (!Number.isFinite(netAmount) || netAmount <= 0) {
    errors.netAmount = 'Net amount must be greater than 0';
  } else if (Number.isFinite(totalAmount) && Math.abs(netAmount - expectedNet) > 5) {
    errors.netAmount = `Net mismatch: expected ₹${expectedNet.toFixed(2)}`;
  }

  const fingerprint = `${row.purchaseDate}|${(row.vendorName || '').trim().toLowerCase()}|${(row.productName || '').trim().toLowerCase()}|${qty}|${rate}`;
  const isDuplicate = existingDuplicates.includes(fingerprint) || Boolean(row.isDuplicateFlag);

  let status = 'Valid';
  if (row.status === 'Approved' || row.status === 'Rejected') {
    status = row.status;
  } else if (Object.keys(errors).length > 0) {
    status = 'Error';
  } else if (isDuplicate) {
    status = 'Duplicate';
  }

  return { errors, status, fingerprint };
}
