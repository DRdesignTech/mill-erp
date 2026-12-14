const { buildSalesReturnPostingLines } = require('./salesReturnPostingRule');
const { buildPurchaseReturnPostingLines } = require('./purchaseReturnPostingRule');

/**
 * Credit Note (to Customer) & Debit Note (to Vendor) Posting Rules (pure functions).
 * Mirror the Sales Return and Purchase Return rules respectively.
 */
function buildCreditNotePostingLines(note) {
  return buildSalesReturnPostingLines({
    customerId: note.customerId,
    taxableAmount: note.taxableAmount,
    freightAndLoadingCharges: note.freightAndLoadingCharges,
    cgstAmount: note.cgstAmount,
    sgstAmount: note.sgstAmount,
    igstAmount: note.igstAmount,
    netReturnTotal: note.netNoteAmount ?? note.netReturnTotal,
  });
}

function buildDebitNotePostingLines(note) {
  return buildPurchaseReturnPostingLines({
    vendorId: note.vendorId,
    goodsAmount: note.goodsAmount ?? note.taxableAmount,
    cgstAmount: note.cgstAmount,
    sgstAmount: note.sgstAmount,
    igstAmount: note.igstAmount,
    netReturnAmount: note.netNoteAmount ?? note.netReturnAmount,
  });
}

module.exports = {
  buildCreditNotePostingLines,
  buildDebitNotePostingLines,
};
