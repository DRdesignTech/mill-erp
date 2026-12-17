/**
 * System header synonyms (English + Hinglish proposal) for purchase Excel column detection.
 * All synonyms are stored normalised (lowercase, single spaces, no punctuation noise).
 */

const IMPORT_FIELD_KEYS = [
  'vendorName',
  'date',
  'billNumber',
  'productName',
  'category',
  'quantity',
  'unit',
  'weight',
  'rate',
  'rateUnit',
  'amount',
  'loading',
  'transportation',
  'labour',
  'commission',
  'otherExpenses',
  'netAmount',
  'remarks',
];

function normalizeHeaderText(raw) {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/[._/\\()[\]{}:;,'"-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DEFAULT_IMPORT_SYNONYMS = [
  // vendorName
  ...['party name', 'vendor', 'vendor name', 'supplier', 'supplier name', 'seller', 'firm', 'firm name', 'name of party', 'party']
    .map((s) => ({ fieldKey: 'vendorName', synonym: s, language: 'EN' })),
  ...['kisan', 'kisan name', 'aadti', 'arhatiya', 'vyapari']
    .map((s) => ({ fieldKey: 'vendorName', synonym: s, language: 'HINGLISH' })),

  // date
  ...['date', 'bill date', 'purchase date', 'dated', 'txn date', 'voucher date', 'entry date', 'invoice date']
    .map((s) => ({ fieldKey: 'date', synonym: s, language: 'EN' })),
  ...['tarikh', 'tareekh', 'dinank']
    .map((s) => ({ fieldKey: 'date', synonym: s, language: 'HINGLISH' })),

  // billNumber
  ...['bill no', 'bill number', 'invoice no', 'invoice number', 'inv no', 'vch no', 'voucher no', 'challan no', 'slip no']
    .map((s) => ({ fieldKey: 'billNumber', synonym: s, language: 'EN' })),
  ...['parchi no', 'bill sankhya']
    .map((s) => ({ fieldKey: 'billNumber', synonym: s, language: 'HINGLISH' })),

  // productName
  ...['item', 'item name', 'product', 'product name', 'product variety', 'item variety', 'product or variety', 'description', 'particulars', 'variety', 'commodity', 'goods', 'grain variety', 'grain']
    .map((s) => ({ fieldKey: 'productName', synonym: s, language: 'EN' })),
  ...['maal', 'jins', 'anaj']
    .map((s) => ({ fieldKey: 'productName', synonym: s, language: 'HINGLISH' })),

  // category
  ...['category', 'product category', 'group', 'type']
    .map((s) => ({ fieldKey: 'category', synonym: s, language: 'EN' })),

  // quantity
  ...['qty', 'quantity', 'bags', 'no of bags', 'number of bags', 'pcs', 'units']
    .map((s) => ({ fieldKey: 'quantity', synonym: s, language: 'EN' })),
  ...['nag', 'bori', 'bora', 'katta']
    .map((s) => ({ fieldKey: 'quantity', synonym: s, language: 'HINGLISH' })),

  // unit
  ...['unit', 'uom', 'unit of measure']
    .map((s) => ({ fieldKey: 'unit', synonym: s, language: 'EN' })),

  // weight
  ...['weight', 'wt', 'net weight', 'net wt', 'net wt kg', 'total weight', 'weight kg', 'kg', 'wt kg']
    .map((s) => ({ fieldKey: 'weight', synonym: s, language: 'EN' })),
  ...['wajan', 'vajan', 'tulai wt']
    .map((s) => ({ fieldKey: 'weight', synonym: s, language: 'HINGLISH' })),

  // rate
  ...['rate', 'purchase rate', 'price', 'unit rate', 'unit price', 'rate qtl', 'rate per quintal', 'rate per kg', 'rate kg', 'rate bag']
    .map((s) => ({ fieldKey: 'rate', synonym: s, language: 'EN' })),
  ...['bhav', 'bhaav', 'dar']
    .map((s) => ({ fieldKey: 'rate', synonym: s, language: 'HINGLISH' })),

  // rateUnit
  ...['rate unit', 'rate uom', 'per unit']
    .map((s) => ({ fieldKey: 'rateUnit', synonym: s, language: 'EN' })),

  // amount
  ...['amount', 'total', 'total amount', 'total purchase amount', 'purchase amount', 'value', 'basic amount', 'basic amt', 'gross amt', 'gross amount', 'taxable amount', 'goods value']
    .map((s) => ({ fieldKey: 'amount', synonym: s, language: 'EN' })),
  ...['rakam', 'kul rakam']
    .map((s) => ({ fieldKey: 'amount', synonym: s, language: 'HINGLISH' })),

  // loading
  ...['loading', 'loading charges', 'unloading', 'loading unloading']
    .map((s) => ({ fieldKey: 'loading', synonym: s, language: 'EN' })),
  ...['hamali', 'hammali', 'bharai', 'utrai']
    .map((s) => ({ fieldKey: 'loading', synonym: s, language: 'HINGLISH' })),

  // transportation
  ...['transport', 'freight', 'transportation', 'transportation charges', 'transport charges', 'truck charge', 'cartage']
    .map((s) => ({ fieldKey: 'transportation', synonym: s, language: 'EN' })),
  ...['bhada', 'gadi bhada', 'kiraya']
    .map((s) => ({ fieldKey: 'transportation', synonym: s, language: 'HINGLISH' })),

  // labour
  ...['labour', 'labor', 'labour charges', 'wages']
    .map((s) => ({ fieldKey: 'labour', synonym: s, language: 'EN' })),
  ...['mazdoori', 'majdoori', 'palledari', 'tulai']
    .map((s) => ({ fieldKey: 'labour', synonym: s, language: 'HINGLISH' })),

  // commission
  ...['commission', 'comm', 'mandi comm', 'mandi commission', 'brokerage']
    .map((s) => ({ fieldKey: 'commission', synonym: s, language: 'EN' })),
  ...['dalali', 'aadat', 'arhat', 'adhat']
    .map((s) => ({ fieldKey: 'commission', synonym: s, language: 'HINGLISH' })),

  // otherExpenses
  ...['other', 'other expenses', 'other charges', 'misc', 'extra', 'miscellaneous']
    .map((s) => ({ fieldKey: 'otherExpenses', synonym: s, language: 'EN' })),
  ...['kharcha', 'anya kharcha']
    .map((s) => ({ fieldKey: 'otherExpenses', synonym: s, language: 'HINGLISH' })),

  // netAmount
  ...['net amount', 'net payable', 'final amount', 'final purchase amount', 'final amt', 'grand total', 'payable', 'net total']
    .map((s) => ({ fieldKey: 'netAmount', synonym: s, language: 'EN' })),
  ...['kul bhugtan', 'shuddh rakam']
    .map((s) => ({ fieldKey: 'netAmount', synonym: s, language: 'HINGLISH' })),

  // remarks
  ...['remarks', 'remark', 'notes', 'note', 'narration', 'comment']
    .map((s) => ({ fieldKey: 'remarks', synonym: s, language: 'EN' })),
];

module.exports = {
  IMPORT_FIELD_KEYS,
  DEFAULT_IMPORT_SYNONYMS,
  normalizeHeaderText,
};
