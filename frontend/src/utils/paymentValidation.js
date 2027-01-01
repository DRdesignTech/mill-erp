/**
 * Mode-specific validation rules for Indian payment methods
 * (Cash, UPI, NEFT, RTGS, IMPS, Bank Transfer, Cheque, Other).
 *
 * Shared by PaymentDetailsForm (live inline errors & hints) and
 * every payment/receipt/expense submit handler.
 */

const REF_ALLOWED_RE = /^[A-Za-z0-9\-/_.]+$/;
const RRN_RE = /^[A-Za-z0-9]{12}$/;
const NEFT_UTR_RE = /^[A-Za-z0-9]{16,22}$/;
const RTGS_UTR_RE = /^[A-Za-z0-9]{22}$/;
const GENERIC_UTR_RE = /^[A-Za-z0-9]{12,22}$/;
const CHEQUE_NO_RE = /^\d{6}$/;
const UPI_ID_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9]{2,64}$/;

export function normalizeModeKey(rawMode) {
  const s = String(rawMode || 'UPI').trim().toUpperCase().replace(/\s+/g, '_');
  return s || 'UPI';
}

export function getPaymentFieldMeta(rawMode) {
  const mode = normalizeModeKey(rawMode);
  switch (mode) {
    case 'CASH':
      return {
        bankRequired: false,
        transactionId: { show: false, required: false, hint: '' },
        rrn: { show: false, required: false, hint: '' },
        utr: { show: false, required: false, hint: '' },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'UPI':
      return {
        bankRequired: true,
        transactionId: {
          show: true,
          required: true,
          label: 'Transaction ID / Reference',
          placeholder: 'e.g. T2612311234567890',
          hint: '6–35 chars (letters, digits, - / _ .)',
        },
        rrn: {
          show: true,
          required: false,
          label: 'RRN Number',
          placeholder: '12-char RRN (e.g. 436512345678)',
          hint: 'Optional — exactly 12 letters/digits',
        },
        utr: {
          show: true,
          required: false,
          label: 'UTR Number (Optional)',
          placeholder: '12–22 char alphanumeric UTR',
          hint: 'Optional — 12 to 22 letters/digits',
        },
        upiId: {
          show: true,
          required: false,
          label: 'UPI Handle / ID',
          placeholder: 'party@okaxis',
          hint: 'Optional — format: name@bank',
        },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'NEFT':
      return {
        bankRequired: true,
        transactionId: {
          show: true,
          required: false,
          label: 'Transaction ID / Reference',
          placeholder: 'e.g. TXN2026123101',
          hint: 'Optional — 6–35 chars',
        },
        rrn: { show: false, required: false, hint: '' },
        utr: {
          show: true,
          required: true,
          label: 'UTR Number',
          placeholder: '16–22 char UTR (e.g. HDFCN26356012345)',
          hint: 'Required — 16 to 22 letters/digits',
        },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'RTGS':
      return {
        bankRequired: true,
        transactionId: {
          show: true,
          required: false,
          label: 'Transaction ID / Reference',
          placeholder: 'e.g. TXN2026123101',
          hint: 'Optional — 6–35 chars',
        },
        rrn: { show: false, required: false, hint: '' },
        utr: {
          show: true,
          required: true,
          label: 'UTR Number',
          placeholder: '22-char RTGS UTR',
          hint: 'Required — exactly 22 letters/digits',
        },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'IMPS':
      return {
        bankRequired: true,
        transactionId: {
          show: true,
          required: false,
          label: 'Transaction ID / Reference',
          placeholder: 'e.g. IMPS2026123101',
          hint: 'Optional — 6–35 chars',
        },
        rrn: {
          show: true,
          required: true,
          label: 'RRN Number',
          placeholder: '12-char RRN (e.g. 436512345678)',
          hint: 'Required — exactly 12 letters/digits',
        },
        utr: { show: false, required: false, hint: '' },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'BANK_TRANSFER':
      return {
        bankRequired: true,
        transactionId: {
          show: true,
          required: false,
          label: 'Transaction ID / Reference',
          placeholder: 'e.g. TXN2026123101',
          hint: 'Provide Transaction ID or UTR (6–35 chars)',
        },
        rrn: { show: false, required: false, hint: '' },
        utr: {
          show: true,
          required: true,
          label: 'UTR Number',
          placeholder: '12–22 char alphanumeric UTR',
          hint: 'Required — 12 to 22 letters/digits',
        },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
    case 'CHEQUE':
      return {
        bankRequired: true,
        transactionId: { show: false, required: false, hint: '' },
        rrn: { show: false, required: false, hint: '' },
        utr: { show: false, required: false, hint: '' },
        upiId: { show: false, required: false, hint: '' },
        cheque: {
          show: true,
          required: true,
          hint: 'Exactly 6 digits',
        },
      };
    default: // OTHER
      return {
        bankRequired: false,
        transactionId: {
          show: true,
          required: false,
          label: 'Transaction ID / Reference',
          placeholder: 'Reference number (optional)',
          hint: 'Optional — 3–35 chars (letters, digits, - / _ .)',
        },
        rrn: { show: false, required: false, hint: '' },
        utr: { show: false, required: false, hint: '' },
        upiId: { show: false, required: false, hint: '' },
        cheque: { show: false, required: false, hint: '' },
      };
  }
}

/**
 * Validates payment details strictly according to the selected payment mode.
 * Returns { valid: boolean, errors: Record<string, string>, firstError: string }.
 */
export function validatePaymentDetails(value = {}) {
  const mode = normalizeModeKey(value.mode || value.paymentMode);
  const meta = getPaymentFieldMeta(mode);
  const errors = {};

  const txn = String(value.transactionId || '').trim().replace(/\s+/g, '');
  const rrn = String(value.rrn || '').trim().replace(/\s+/g, '');
  const utr = String(value.utr || '').trim().replace(/\s+/g, '');
  const upiId = String(value.bankUpiDetails || value.counterpartyUpi || '').trim();
  const chequeNo = String(value.instrumentNumber || value.chequeNumber || '').trim().replace(/\s+/g, '');
  const chequeDate = String(value.instrumentDate || value.chequeDate || '').trim();
  const bankId = String(value.companyBankAccountId || value.bankAccountId || '').trim();

  if (meta.bankRequired && !/^[0-9a-f-]{36}$/i.test(bankId)) {
    errors.companyBankAccountId = `Select a company bank account for ${mode.replace('_', ' ')}.`;
  }

  // Transaction ID
  if (meta.transactionId.show) {
    if (meta.transactionId.required && !txn) {
      errors.transactionId = `Transaction ID is required for ${mode.replace('_', ' ')}.`;
    } else if (txn) {
      const minLen = mode === 'OTHER' ? 3 : 6;
      if (txn.length < minLen || txn.length > 35) {
        errors.transactionId = `Transaction ID must be ${minLen} to 35 characters.`;
      } else if (!REF_ALLOWED_RE.test(txn)) {
        errors.transactionId = 'Only letters, digits, -, /, _, and . are allowed.';
      }
    }
  }

  // RRN
  if (meta.rrn.show) {
    if (meta.rrn.required && !rrn) {
      errors.rrn = `12-character RRN Number is required for ${mode}.`;
    } else if (rrn && !RRN_RE.test(rrn)) {
      errors.rrn = 'RRN must be exactly 12 letters/digits (no spaces or symbols).';
    }
  }

  // UTR
  if (meta.utr.show) {
    if (meta.utr.required && !utr) {
      errors.utr =
        mode === 'RTGS'
          ? '22-character UTR Number is required for RTGS.'
          : mode === 'NEFT'
          ? 'UTR Number (16–22 chars) is required for NEFT.'
          : 'UTR Number (12–22 chars) is required for Bank Transfer.';
    } else if (utr) {
      if (mode === 'RTGS' && !RTGS_UTR_RE.test(utr)) {
        errors.utr = 'RTGS UTR must be exactly 22 letters/digits (no spaces or symbols).';
      } else if (mode === 'NEFT' && !NEFT_UTR_RE.test(utr)) {
        errors.utr = 'NEFT UTR must be 16 to 22 letters/digits (no spaces or symbols).';
      } else if (!GENERIC_UTR_RE.test(utr)) {
        errors.utr = 'UTR must be 12 to 22 letters/digits (no spaces or symbols).';
      }
    }
  }

  // UPI Handle
  if (meta.upiId.show && upiId && !UPI_ID_RE.test(upiId)) {
    errors.bankUpiDetails = 'Enter a valid UPI ID (e.g. name@okaxis).';
  }

  // Cheque
  if (meta.cheque.show) {
    if (!chequeNo) {
      errors.instrumentNumber = 'Cheque Number is required.';
    } else if (!CHEQUE_NO_RE.test(chequeNo)) {
      errors.instrumentNumber = 'Cheque Number must be exactly 6 digits.';
    }
    if (!chequeDate) {
      errors.instrumentDate = 'Cheque Date is required.';
    }
  }

  const firstError = Object.values(errors)[0] || '';
  return { valid: !firstError, errors, firstError };
}
