const { AppError } = require('../../utils/errors');
const { formatMoney } = require('../../utils/money');
const { formatCalendarDate, parseCalendarDate } = require('../../utils/dates');
const { SYSTEM_ACCOUNT_CODES } = require('../../utils/defaultChartOfAccounts');
const { resolveAccountByCode } = require('../accounting/accountResolver');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');

const PAYMENT_MODES = ['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
const REF_ALLOWED_RE = /^[A-Za-z0-9\-/_.]+$/;
const SCI_NOTATION_RE = /^\d+(\.\d+)?[eE][+-]?\d+$/;
const TRAILING_DOT_ZERO_RE = /^\d+\.0+$/;

const RRN_RE = /^[A-Za-z0-9]{12}$/;
const NEFT_UTR_RE = /^[A-Za-z0-9]{16,22}$/;
const RTGS_UTR_RE = /^[A-Za-z0-9]{22}$/;
const GENERIC_UTR_RE = /^[A-Za-z0-9]{12,22}$/;
const CHEQUE_NO_RE = /^\d{6}$/;
const UPI_ID_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9]{2,64}$/;

const DEFAULT_RULES_BY_MODE = {
  CASH: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  UPI: { transactionIdRule: 'REQUIRED', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  NEFT: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'REQUIRED', instrumentNumberRule: 'OPTIONAL' },
  RTGS: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'REQUIRED', instrumentNumberRule: 'OPTIONAL' },
  IMPS: { transactionIdRule: 'OPTIONAL', rrnRule: 'REQUIRED', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
  BANK_TRANSFER: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'REQUIRED', instrumentNumberRule: 'OPTIONAL' },
  CHEQUE: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'REQUIRED' },
  OTHER: { transactionIdRule: 'OPTIONAL', rrnRule: 'OPTIONAL', utrRule: 'OPTIONAL', instrumentNumberRule: 'OPTIONAL' },
};

function normalizePaymentMode(raw) {
  if (!raw) return null;
  const upper = String(raw).trim().toUpperCase().replace(/\s+/g, '_');
  if (PAYMENT_MODES.includes(upper)) return upper;
  return null;
}

/**
 * Validates and preserves reference strings (UTR, RRN, transactionId, cheque/instrument number)
 * strictly as text so leading zeros and long digit sequences never corrupt.
 */
function sanitizePaymentReference(rawValue, fieldName, warnings = []) {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, norm: null };
  }
  if (typeof rawValue === 'number') {
    throw new AppError('VALIDATION_ERROR', `${fieldName} must be provided as text, not a numeric type`, [
      { field: fieldName, message: `${fieldName} must be a string to preserve leading zeros and digits` },
    ]);
  }
  const collapsed = String(rawValue).trim().replace(/\s+/g, '');
  if (!collapsed) {
    return { value: null, norm: null };
  }
  if (collapsed.length > 35) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} exceeds maximum length of 35 characters`, [
      { field: fieldName, message: 'Maximum 35 characters allowed' },
    ]);
  }
  if (SCI_NOTATION_RE.test(collapsed) || TRAILING_DOT_ZERO_RE.test(collapsed)) {
    warnings.push({
      code: 'LOOKS_LIKE_SPREADSHEET_NUMBER',
      field: fieldName,
      message: `${fieldName} ("${collapsed}") looks like a spreadsheet-converted number; confirm it is exact text`,
    });
  } else if (!REF_ALLOWED_RE.test(collapsed)) {
    throw new AppError('VALIDATION_ERROR', `${fieldName} may only contain letters, digits, -, /, _, or .`, [
      { field: fieldName, message: 'Contains disallowed characters' },
    ]);
  }

  return {
    value: collapsed,
    norm: collapsed.toUpperCase(),
  };
}

async function getModeRule(tx, mode) {
  const row = await tx.paymentModeRule.findUnique({ where: { mode } });
  return row || { mode, ...(DEFAULT_RULES_BY_MODE[mode] || DEFAULT_RULES_BY_MODE.OTHER), isActive: true };
}

/**
 * Validates payment mode, receiving/paying bank account, text references, rule enforcement,
 * and duplicate UTR / RRN / (transactionId + amount + date) checks.
 */
async function validateAndNormalizePaymentDetails(
  tx,
  input = {},
  {
    amount,
    voucherDate,
    excludeEntityType = null,
    excludeEntityId = null,
    acknowledgeWarnings = false,
    confirmDuplicate = false,
    actorUserId = null,
    ip = null,
    requestId = null,
  } = {}
) {
  const mode = normalizePaymentMode(input.paymentMode || input.mode);
  if (!mode) {
    throw new AppError('VALIDATION_ERROR', `Invalid paymentMode "${input.paymentMode || input.mode}"`, [
      { field: 'paymentMode', message: `Allowed modes: ${PAYMENT_MODES.join(', ')}` },
    ]);
  }

  const rule = await getModeRule(tx, mode);
  if (rule.isActive === false) {
    throw new AppError('VALIDATION_ERROR', `Payment mode "${mode}" is currently disabled`, [
      { field: 'paymentMode', message: 'Payment mode is inactive' },
    ]);
  }

  let companyBankAccountId = input.companyBankAccountId || null;
  if (mode === 'CASH') {
    companyBankAccountId = null;
  } else if (mode !== 'OTHER') {
    if (!companyBankAccountId) {
      throw new AppError('VALIDATION_ERROR', `companyBankAccountId is required for ${mode} payments`, [
        { field: 'companyBankAccountId', message: `Select a company bank account for ${mode}` },
      ]);
    }
  }

  if (companyBankAccountId) {
    const bank = await tx.companyBankAccount.findUnique({
      where: { id: companyBankAccountId },
      select: { id: true, label: true, bankName: true, isActive: true },
    });
    if (!bank || !bank.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Selected company bank account not found or is inactive', [
        { field: 'companyBankAccountId', message: 'Valid active company bank account is required' },
      ]);
    }
  }

  const warnings = [];
  const txnRef = sanitizePaymentReference(input.transactionId, 'transactionId', warnings);
  const rrnRef = sanitizePaymentReference(input.rrn, 'rrn', warnings);
  const utrRef = sanitizePaymentReference(input.utr, 'utr', warnings);
  const instRef = sanitizePaymentReference(input.instrumentNumber ?? input.chequeNumber, 'instrumentNumber', warnings);
  const rawUpiId = (input.counterpartyUpi ?? input.bankUpiDetails)
    ? String(input.counterpartyUpi ?? input.bankUpiDetails).trim()
    : null;

  // Mode-specific format validations
  if (mode !== 'CASH') {
    const minTxnLen = mode === 'OTHER' ? 3 : 6;
    if (txnRef.value && txnRef.value.length < minTxnLen) {
      throw new AppError('VALIDATION_ERROR', `transactionId must be at least ${minTxnLen} characters for ${mode}`, [
        { field: 'transactionId', message: `Minimum ${minTxnLen} characters required` },
      ]);
    }
  }
  if (rrnRef.value && !RRN_RE.test(rrnRef.value)) {
    throw new AppError('VALIDATION_ERROR', 'RRN must be exactly 12 alphanumeric characters', [
      { field: 'rrn', message: 'RRN must be exactly 12 letters/digits' },
    ]);
  }
  if (utrRef.value) {
    if (mode === 'RTGS' && !RTGS_UTR_RE.test(utrRef.value)) {
      throw new AppError('VALIDATION_ERROR', 'RTGS UTR must be exactly 22 alphanumeric characters', [
        { field: 'utr', message: 'RTGS UTR must be exactly 22 letters/digits' },
      ]);
    }
    if (mode === 'NEFT' && !NEFT_UTR_RE.test(utrRef.value)) {
      throw new AppError('VALIDATION_ERROR', 'NEFT UTR must be 16 to 22 alphanumeric characters', [
        { field: 'utr', message: 'NEFT UTR must be 16 to 22 letters/digits' },
      ]);
    }
    if ((mode === 'BANK_TRANSFER' || mode === 'UPI') && !GENERIC_UTR_RE.test(utrRef.value)) {
      throw new AppError('VALIDATION_ERROR', 'UTR must be 12 to 22 alphanumeric characters', [
        { field: 'utr', message: 'UTR must be 12 to 22 letters/digits' },
      ]);
    }
  }
  if (mode === 'CHEQUE' && instRef.value && !CHEQUE_NO_RE.test(instRef.value)) {
    throw new AppError('VALIDATION_ERROR', 'Cheque number must be exactly 6 digits', [
      { field: 'instrumentNumber', message: 'Cheque number must be exactly 6 digits' },
    ]);
  }
  if (mode === 'UPI' && rawUpiId && !UPI_ID_RE.test(rawUpiId)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid UPI ID format (expected name@bank)', [
      { field: 'bankUpiDetails', message: 'Enter a valid UPI ID (e.g. name@okaxis)' },
    ]);
  }

  const ruleFieldChecks = [
    ['transactionId', rule.transactionIdRule, txnRef.value],
    ['rrn', rule.rrnRule, rrnRef.value],
    ['utr', rule.utrRule, utrRef.value],
    ['instrumentNumber', rule.instrumentNumberRule, instRef.value],
  ];

  for (const [field, policyLevel, val] of ruleFieldChecks) {
    if (!val && policyLevel === 'REQUIRED') {
      throw new AppError('VALIDATION_ERROR', `${field} is required for ${mode} mode`, [
        { field, message: `${field} is required when mode is ${mode}` },
      ]);
    }
    if (!val && policyLevel === 'RECOMMENDED') {
      warnings.push({
        code: 'RECOMMENDED_FIELD_MISSING',
        field,
        message: `${field} is recommended for ${mode} mode`,
      });
    }
  }

  if (warnings.length > 0 && !acknowledgeWarnings) {
    throw new AppError(
      'VALIDATION_ERROR',
      warnings[0].message,
      warnings.map((w) => ({ field: w.field, message: w.message })),
      null,
      { requiresAcknowledgement: true, warnings }
    );
  }

  let transactionDate = null;
  if (input.transactionDate) {
    transactionDate = parseCalendarDate(input.transactionDate);
    if (!transactionDate) {
      throw new AppError('VALIDATION_ERROR', 'transactionDate must be YYYY-MM-DD', [
        { field: 'transactionDate', message: 'Invalid date format' },
      ]);
    }
  }

  let instrumentDate = null;
  const rawInstDate = input.instrumentDate || input.chequeDate;
  if (rawInstDate) {
    instrumentDate = parseCalendarDate(rawInstDate);
    if (!instrumentDate) {
      throw new AppError('VALIDATION_ERROR', 'instrumentDate must be YYYY-MM-DD', [
        { field: 'instrumentDate', message: 'Invalid date format' },
      ]);
    }
  }

  // Duplicate payment reference check across non-cancelled Receipts (and Payments when added in Part B)
  let duplicateRefDetails = null;
  const amtFormatted = amount !== undefined && amount !== null ? formatMoney(amount) : null;
  const dateForTxnMatch = transactionDate || (voucherDate ? parseCalendarDate(voucherDate) : null);

  const orConditions = [];
  if (utrRef.norm) orConditions.push({ utrNorm: utrRef.norm });
  if (rrnRef.norm) orConditions.push({ rrnNorm: rrnRef.norm });
  if (txnRef.norm && amtFormatted && dateForTxnMatch) {
    orConditions.push({
      AND: [
        { transactionIdNorm: txnRef.norm },
        { receivedAmount: amtFormatted },
        {
          OR: [
            { transactionDate: dateForTxnMatch },
            { receiptDate: dateForTxnMatch },
          ],
        },
      ],
    });
  }

  if (orConditions.length > 0) {
    const dupReceipt = await tx.receipt.findFirst({
      where: {
        status: { not: 'CANCELLED' },
        ...(excludeEntityType === 'RECEIPT' && excludeEntityId ? { id: { not: excludeEntityId } } : {}),
        OR: orConditions,
      },
      select: {
        id: true,
        receiptNumber: true,
        receiptDate: true,
        receivedAmount: true,
        utr: true,
        rrn: true,
        transactionId: true,
        status: true,
      },
    });

    if (dupReceipt) {
      const matchedFields = [];
      if (utrRef.norm && dupReceipt.utr && dupReceipt.utr.toUpperCase() === utrRef.norm) matchedFields.push('UTR');
      if (rrnRef.norm && dupReceipt.rrn && dupReceipt.rrn.toUpperCase() === rrnRef.norm) matchedFields.push('RRN');
      if (txnRef.norm && dupReceipt.transactionId && dupReceipt.transactionId.toUpperCase() === txnRef.norm) matchedFields.push('transactionId');

      duplicateRefDetails = {
        voucherType: 'RECEIPT',
        voucherId: dupReceipt.id,
        voucherNumber: dupReceipt.receiptNumber || dupReceipt.id,
        voucherDate: formatCalendarDate(dupReceipt.receiptDate),
        amount: formatMoney(dupReceipt.receivedAmount),
        status: dupReceipt.status,
        matchedFields,
      };
    }

    // Also check Payments table when it exists (Part B)
    if (!duplicateRefDetails && typeof tx.payment?.findFirst === 'function') {
      const payOr = [];
      if (utrRef.norm) payOr.push({ utrNorm: utrRef.norm });
      if (rrnRef.norm) payOr.push({ rrnNorm: rrnRef.norm });
      if (txnRef.norm && amtFormatted && dateForTxnMatch) {
        payOr.push({
          AND: [
            { transactionIdNorm: txnRef.norm },
            { amount: amtFormatted },
            {
              OR: [
                { transactionDate: dateForTxnMatch },
                { paymentDate: dateForTxnMatch },
              ],
            },
          ],
        });
      }
      if (payOr.length > 0) {
        const dupPayment = await tx.payment.findFirst({
          where: {
            status: { not: 'CANCELLED' },
            ...(excludeEntityType === 'PAYMENT' && excludeEntityId ? { id: { not: excludeEntityId } } : {}),
            OR: payOr,
          },
          select: {
            id: true,
            paymentNumber: true,
            paymentDate: true,
            amount: true,
            utr: true,
            rrn: true,
            transactionId: true,
            status: true,
          },
        });
        if (dupPayment) {
          const matchedFields = [];
          if (utrRef.norm && dupPayment.utr && dupPayment.utr.toUpperCase() === utrRef.norm) matchedFields.push('UTR');
          if (rrnRef.norm && dupPayment.rrn && dupPayment.rrn.toUpperCase() === rrnRef.norm) matchedFields.push('RRN');
          if (txnRef.norm && dupPayment.transactionId && dupPayment.transactionId.toUpperCase() === txnRef.norm) matchedFields.push('transactionId');

          duplicateRefDetails = {
            voucherType: 'PAYMENT',
            voucherId: dupPayment.id,
            voucherNumber: dupPayment.paymentNumber || dupPayment.id,
            voucherDate: formatCalendarDate(dupPayment.paymentDate),
            amount: formatMoney(dupPayment.amount),
            status: dupPayment.status,
            matchedFields,
          };
        }
      }
    }

    if (duplicateRefDetails && !confirmDuplicate) {
      throw new AppError(
        'DUPLICATE_PAYMENT_REFERENCE',
        `Duplicate payment reference (${duplicateRefDetails.matchedFields.join(', ')}) already recorded on ${duplicateRefDetails.voucherNumber}`,
        null,
        null,
        { existingVoucher: duplicateRefDetails }
      );
    }

    if (duplicateRefDetails && confirmDuplicate) {
      await logActivity(tx, {
        userId: actorUserId,
        action: 'DUPLICATE_PAYMENT_REFERENCE_CONFIRMED',
        entityType: (excludeEntityType || 'payment_reference').toLowerCase(),
        entityId: excludeEntityId || null,
        after: duplicateRefDetails,
        ip,
        requestId,
      });

      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.DUPLICATE_PAYMENT_REFERENCE,
        entityType: excludeEntityType || 'PAYMENT_REFERENCE',
        entityId: excludeEntityId || duplicateRefDetails.voucherId,
        payload: {
          ...duplicateRefDetails,
          confirmedById: actorUserId,
        },
      });
    }
  }

  return {
    paymentMode: mode,
    companyBankAccountId,
    transactionId: txnRef.value,
    transactionIdNorm: txnRef.norm,
    rrn: rrnRef.value,
    rrnNorm: rrnRef.norm,
    utr: utrRef.value,
    utrNorm: utrRef.norm,
    transactionDate,
    counterpartyBank: input.counterpartyBank ? String(input.counterpartyBank).trim() : null,
    counterpartyUpi: (input.counterpartyUpi ?? input.bankUpiDetails)
      ? String(input.counterpartyUpi ?? input.bankUpiDetails).trim()
      : null,
    instrumentNumber: instRef.value,
    instrumentNumberNorm: instRef.norm,
    instrumentDate,
    remarks: input.remarks ? String(input.remarks).trim() : null,
    confirmDuplicate: Boolean(confirmDuplicate && duplicateRefDetails),
    duplicateRefDetails,
    warnings,
  };
}

/**
 * Resolves the GL account ID + code for CASH / OTHER / CompanyBankAccount.
 */
async function resolveCashOrBankLedgerAccount(tx, paymentMode, companyBankAccountId) {
  if (paymentMode === 'CASH' || !companyBankAccountId) {
    const cashAcc = await resolveAccountByCode(tx, SYSTEM_ACCOUNT_CODES.CASH_IN_HAND);
    return cashAcc;
  }
  const ledgerAcc = await tx.account.findFirst({
    where: { companyBankAccountId, isActive: true },
  });
  if (!ledgerAcc) {
    throw new AppError('NOT_FOUND', 'Linked GL ledger account not found for selected company bank account');
  }
  return ledgerAcc;
}

module.exports = {
  PAYMENT_MODES,
  normalizePaymentMode,
  sanitizePaymentReference,
  validateAndNormalizePaymentDetails,
  resolveCashOrBankLedgerAccount,
};
