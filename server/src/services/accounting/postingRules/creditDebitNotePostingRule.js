const { SYSTEM_ACCOUNT_CODES } = require('../../../utils/defaultChartOfAccounts');
const { roundHalfUp, toDecimal } = require('../../../utils/money');
const { addLineIfPositive, balanceWithRoundOff } = require('./roundOffHelper');
const { buildSalesReturnPostingLines } = require('./salesReturnPostingRule');
const { buildPurchaseReturnPostingLines } = require('./purchaseReturnPostingRule');

/**
 * Credit Note & Debit Note Posting Rules (pure functions) across all four M6 types:
 * - SALES_CREDIT: Dr Sales Returns (4002), Dr GST Output, Cr Customer (1100)
 * - SALES_DEBIT:  Dr Customer (1100), Cr Sales (4001), Cr GST Output
 * - PURCHASE_DEBIT: Dr Vendor (2001), Cr Purchase Returns (5002), Cr GST Input
 * - PURCHASE_CREDIT: Dr Purchase (5001), Dr GST Input, Cr Vendor (2001)
 */
function buildCreditNotePostingLines(note) {
  return buildSalesReturnPostingLines({
    customerId: note.partyId || note.customerId,
    taxableAmount: note.taxableAmount,
    freightAndLoadingCharges: note.freightAndLoadingCharges,
    cgstAmount: note.cgstAmount,
    sgstAmount: note.sgstAmount,
    igstAmount: note.igstAmount,
    netReturnTotal: note.totalAmount ?? note.netNoteAmount ?? note.netReturnTotal,
  });
}

function buildSalesDebitNotePostingLines(note) {
  const lines = [];
  const computed = toDecimal(note.taxableAmount || 0)
    .plus(note.freightAndLoadingCharges || 0)
    .plus(note.cgstAmount || 0)
    .plus(note.sgstAmount || 0)
    .plus(note.igstAmount || 0);
  const debitAmt = (note.totalAmount ?? note.netNoteAmount) !== undefined && (note.totalAmount ?? note.netNoteAmount) !== null
    ? roundHalfUp(note.totalAmount ?? note.netNoteAmount)
    : roundHalfUp(computed);

  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_DEBTORS,
    partyId: note.partyId || note.customerId,
    side: 'DEBIT',
    amount: debitAmt,
    narration: 'Customer debit note receivable',
  });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.SALES, side: 'CREDIT', amount: note.taxableAmount, narration: 'Sales debit note adjustment' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.OTHER_INCOME, side: 'CREDIT', amount: note.freightAndLoadingCharges, narration: 'Charges recovered on debit note' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_CGST, side: 'CREDIT', amount: note.cgstAmount, narration: 'CGST Output' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_SGST, side: 'CREDIT', amount: note.sgstAmount, narration: 'SGST Output' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_OUTPUT_IGST, side: 'CREDIT', amount: note.igstAmount, narration: 'IGST Output' });

  return balanceWithRoundOff(lines);
}

function buildDebitNotePostingLines(note) {
  return buildPurchaseReturnPostingLines({
    vendorId: note.partyId || note.vendorId,
    goodsAmount: note.goodsAmount ?? note.taxableAmount,
    cgstAmount: note.cgstAmount,
    sgstAmount: note.sgstAmount,
    igstAmount: note.igstAmount,
    netReturnAmount: note.totalAmount ?? note.netNoteAmount ?? note.netReturnAmount,
  });
}

function buildPurchaseCreditNotePostingLines(note) {
  const lines = [];
  const goods = note.goodsAmount ?? note.taxableAmount;
  const computed = toDecimal(goods || 0)
    .plus(note.cgstAmount || 0)
    .plus(note.sgstAmount || 0)
    .plus(note.igstAmount || 0);
  const creditAmt = (note.totalAmount ?? note.netNoteAmount) !== undefined && (note.totalAmount ?? note.netNoteAmount) !== null
    ? roundHalfUp(note.totalAmount ?? note.netNoteAmount)
    : roundHalfUp(computed);

  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.PURCHASE, side: 'DEBIT', amount: goods, narration: 'Purchase credit note adjustment' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_CGST, side: 'DEBIT', amount: note.cgstAmount, narration: 'CGST Input' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_SGST, side: 'DEBIT', amount: note.sgstAmount, narration: 'SGST Input' });
  addLineIfPositive(lines, { accountCode: SYSTEM_ACCOUNT_CODES.GST_INPUT_IGST, side: 'DEBIT', amount: note.igstAmount, narration: 'IGST Input' });
  addLineIfPositive(lines, {
    accountCode: SYSTEM_ACCOUNT_CODES.SUNDRY_CREDITORS,
    partyId: note.partyId || note.vendorId,
    side: 'CREDIT',
    amount: creditAmt,
    narration: 'Vendor credit note payable',
  });

  return balanceWithRoundOff(lines);
}

function buildAdjustmentNotePostingLines(note) {
  switch (String(note.noteType || '').toUpperCase()) {
    case 'SALES_CREDIT':
      return buildCreditNotePostingLines(note);
    case 'SALES_DEBIT':
      return buildSalesDebitNotePostingLines(note);
    case 'PURCHASE_DEBIT':
      return buildDebitNotePostingLines(note);
    case 'PURCHASE_CREDIT':
      return buildPurchaseCreditNotePostingLines(note);
    default:
      throw new Error(`Unsupported adjustment noteType: ${note.noteType}`);
  }
}

module.exports = {
  buildCreditNotePostingLines,
  buildSalesDebitNotePostingLines,
  buildDebitNotePostingLines,
  buildPurchaseCreditNotePostingLines,
  buildAdjustmentNotePostingLines,
};
