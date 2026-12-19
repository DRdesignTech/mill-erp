// Strict plain-text template renderer for M8 notifications.
// Only whitelisted payload keys may be interpolated; sensitive fields are never exposed.

const ALLOWED_TEMPLATE_KEYS = new Set([
  'fileName',
  'batchNumber',
  'validRows',
  'errorRows',
  'reason',
  'voucherNumber',
  'invoiceNumber',
  'receiptNumber',
  'paymentNumber',
  'expenseNumber',
  'documentNumber',
  'pickupNumber',
  'statementNumber',
  'entityNumber',
  'entityType',
  'vendorName',
  'customerName',
  'productName',
  'warehouseName',
  'amount',
  'billNumber',
  'levelNo',
  'comment',
  'scheduledDate',
  'varianceKg',
  'currentKg',
  'daysOverdue',
  'totalRows',
  'count',
  'label',
  'hoursWaiting',
  'reportKey',
  'format',
  'rowCount',
]);

const SENSITIVE_KEY_PATTERN = /(account|balance|password|secret|token|pan\b|gstin|upi|utr|rrn|checksum|key|email|mobile|phone)/i;

function escapePlainText(val, maxLen = 200) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // Strip HTML tags / control chars safely
  str = str.replace(/[<>]/g, (ch) => (ch === '<' ? '&lt;' : '&gt;'));
  str = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  str = str.trim();
  if (str.length > maxLen) {
    str = `${str.slice(0, maxLen - 3)}...`;
  }
  return str;
}

function renderTemplate(template, payload = {}, maxTotalLen = 600) {
  if (!template) return '';
  const safePayload = payload && typeof payload === 'object' ? payload : {};
  const rendered = String(template).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    if (!ALLOWED_TEMPLATE_KEYS.has(key) || SENSITIVE_KEY_PATTERN.test(key)) {
      return '';
    }
    const raw = safePayload[key];
    return escapePlainText(raw, 160);
  });
  return rendered.length > maxTotalLen ? `${rendered.slice(0, maxTotalLen - 3)}...` : rendered;
}

module.exports = {
  ALLOWED_TEMPLATE_KEYS,
  renderTemplate,
  escapePlainText,
};
