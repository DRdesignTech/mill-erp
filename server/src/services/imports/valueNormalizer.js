const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { UNIT_TO_KG_FACTOR } = require('../../configs/constants');
const { excelSerialToIsoDate } = require('./spreadsheetReader');

const MONTHS_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const NA_LITERALS = new Set(['na', 'n/a', 'nil', 'null', 'none', 'tbd', 'nan', '-', '--', '---']);

function isValidCalendarYMD(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function toIsoYMD(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandTwoDigitYear(yy, pivot = 69) {
  if (yy >= 100) return yy;
  return yy <= pivot ? 2000 + yy : 1900 + yy;
}

function unwrapCellValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object' && !(raw instanceof Date) && ('rawValue' in raw || 'formulaNoValue' in raw)) {
    if (raw.formulaNoValue || raw.noCachedResult) {
      return { noCachedResult: true, formula: raw.formulaText || raw.formula || null };
    }
    return raw.rawValue !== undefined ? raw.rawValue : null;
  }
  return raw;
}

function unwrapCellDisplayText(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object' && !(raw instanceof Date) && ('displayText' in raw || 'formulaNoValue' in raw)) {
    if (raw.formulaNoValue || raw.noCachedResult) return '';
    return String(raw.displayText ?? '').trim();
  }
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).trim();
}

/**
 * Normalizes a spreadsheet date cell to YYYY-MM-DD with day-first preference and ambiguity tracking.
 */
function normalizeDateValue(rawInput, { date1904 = false, twoDigitYearPivot = 69, dateFormatHint = 'DMY' } = {}) {
  const raw = unwrapCellValue(rawInput);
  if (raw === null || raw === undefined) {
    return { value: null, empty: true, ambiguous: false };
  }

  if (typeof raw === 'object' && raw.noCachedResult) {
    return {
      value: null,
      ambiguous: false,
      errorCode: 'FORMULA_NO_VALUE',
      message: 'Formula cell has no cached result value',
    };
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: 'Invalid calendar date' };
    }
    const y = raw.getUTCFullYear();
    const m = raw.getUTCMonth() + 1;
    const d = raw.getUTCDate();
    if (!isValidCalendarYMD(y, m, d)) {
      return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: 'Invalid calendar date' };
    }
    return { value: toIsoYMD(y, m, d), ambiguous: false };
  }

  if (typeof raw === 'number') {
    const iso = excelSerialToIsoDate(raw, date1904);
    if (!iso) {
      return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid Excel date serial: ${raw}` };
    }
    return { value: iso, ambiguous: false };
  }

  const text = String(raw).trim();
  if (!text) {
    return { value: null, empty: true, ambiguous: false };
  }
  if (text.startsWith('=')) {
    return {
      value: null,
      ambiguous: false,
      errorCode: 'FORMULA_NO_VALUE',
      message: 'Date cell contains an uncached formula',
    };
  }
  if (NA_LITERALS.has(text.toLowerCase())) {
    return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date literal "${text}"` };
  }

  // Excel serial passed as numeric string in CSV/text cell (e.g., 45640)
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial >= 25000 && serial <= 80000) {
      const iso = excelSerialToIsoDate(serial, date1904);
      if (iso) return { value: iso, ambiguous: false };
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarYMD(y, m, d)) {
      return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date "${text}"` };
    }
    return { value: toIsoYMD(y, m, d), ambiguous: false };
  }

  // Named month: 12-Dec-2026, 12 Dec 26, Dec 12 2026
  const namedDmy = text.match(/^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s/-]+(\d{2,4})$/);
  if (namedDmy) {
    const d = Number(namedDmy[1]);
    const m = MONTHS_MAP[namedDmy[2].toLowerCase()];
    const y = expandTwoDigitYear(Number(namedDmy[3]), twoDigitYearPivot);
    if (!m || !isValidCalendarYMD(y, m, d)) {
      return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date "${text}"` };
    }
    return { value: toIsoYMD(y, m, d), ambiguous: false };
  }

  // Numeric DD/MM/YYYY, DD-MM-YYYY, DD.MM.YY (Indian day-first convention)
  const sepMatch = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?)?$/);
  if (sepMatch) {
    const part1 = Number(sepMatch[1]);
    const part2 = Number(sepMatch[2]);
    const year = expandTwoDigitYear(Number(sepMatch[3]), twoDigitYearPivot);

    if (dateFormatHint === 'MDY' && part1 <= 12 && part2 <= 31) {
      if (!isValidCalendarYMD(year, part1, part2)) {
        return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date "${text}"` };
      }
      return { value: toIsoYMD(year, part1, part2), ambiguous: false };
    }

    // Default Indian DMY
    if (part1 <= 31 && part2 <= 12) {
      if (!isValidCalendarYMD(year, part2, part1)) {
        return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date "${text}"` };
      }
      const ambiguous = part1 <= 12 && part2 <= 12 && part1 !== part2;
      return { value: toIsoYMD(year, part2, part1), ambiguous };
    }

    return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Invalid date "${text}"` };
  }

  return { value: null, ambiguous: false, errorCode: 'INVALID_DATE', message: `Unrecognized date format "${text}"` };
}

/**
 * Parses Indian/Western formatted numbers and currency strings into exact Decimal string.
 */
function normalizeNumericValue(rawInput, { allowZero = true, allowNegative = false, decimalPlaces = null } = {}) {
  const raw = unwrapCellValue(rawInput);
  if (raw === null || raw === undefined) {
    return { value: null, empty: true };
  }

  if (typeof raw === 'object' && raw.noCachedResult) {
    return { value: null, errorCode: 'FORMULA_NO_VALUE', message: 'Formula cell has no cached result value' };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { value: null, errorCode: 'INVALID_NUMBER', message: 'Non-finite numeric value' };
    }
    const dec = new Decimal(String(raw));
    return finalizeDecimalResult(dec, { allowZero, allowNegative, decimalPlaces, rawText: String(raw) });
  }

  const text = String(raw).replace(/\u00A0/g, ' ').trim();
  if (!text) {
    return { value: null, empty: true };
  }
  if (text.startsWith('=')) {
    return { value: null, errorCode: 'FORMULA_NO_VALUE', message: 'Formula cell has no cached result value' };
  }
  if (NA_LITERALS.has(text.toLowerCase())) {
    return { value: null, errorCode: 'INVALID_NUMBER', message: `Numeric value cannot be "${text}"` };
  }

  let cleaned = text;
  let negative = false;
  if (/^\(.*\)$/.test(cleaned)) {
    negative = true;
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Strip currency markers, trailing "/-" and commas/spaces
  cleaned = cleaned
    .replace(/₹|INR|Rs\.?/gi, '')
    .replace(/\/-\s*$/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .trim();

  if (cleaned.startsWith('-')) {
    negative = !negative;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) {
    return { value: null, errorCode: 'INVALID_NUMBER', message: `Invalid numeric value "${text}"` };
  }

  let dec = new Decimal(cleaned);
  if (negative && !dec.isZero()) {
    dec = dec.neg();
  }
  return finalizeDecimalResult(dec, { allowZero, allowNegative, decimalPlaces, rawText: text });
}

function finalizeDecimalResult(dec, { allowZero, allowNegative, decimalPlaces, rawText }) {
  if (!allowNegative && dec.lt(0)) {
    return { value: null, errorCode: 'INVALID_NUMBER', message: `Negative value "${rawText}" is not allowed` };
  }
  if (!allowZero && dec.isZero()) {
    return { value: null, errorCode: 'INVALID_NUMBER', message: `Zero value "${rawText}" is not allowed here` };
  }
  if (decimalPlaces !== null) {
    return { value: dec.toFixed(decimalPlaces), decimal: dec };
  }
  return { value: dec.toString(), decimal: dec };
}

function normalizeUnit(rawUnit) {
  if (rawUnit === null || rawUnit === undefined) return null;
  const norm = String(rawUnit)
    .toLowerCase()
    .replace(/[._/\-()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;

  if (['kg', 'kgs', 'kilogram', 'kilograms', 'kilo'].includes(norm)) return 'KG';
  if (['qtl', 'qtls', 'quintal', 'quintals', 'q', 'qntl'].includes(norm)) return 'QUINTAL';
  if (['ton', 'tons', 'tonne', 'tonnes', 'mt', 'metric ton', 'metric tons'].includes(norm)) return 'TON';
  if (['bag', 'bags', 'bori', 'bora', 'katta', 'kattas', 'nag', 'nags', 'pkt', 'packet', 'pack'].includes(norm)) {
    return 'BAG';
  }
  return null;
}

/**
 * Converts a rate expressed per `rateUnit` into the equivalent rate per `lineUnit`.
 */
function convertRateToLineUnit(rateStrOrDec, rateUnit, lineUnit, bagWeightKg = null) {
  const rateDec = toDecimal(rateStrOrDec);
  if (!rateUnit || !lineUnit || rateUnit === lineUnit) {
    return { rate: formatMoney(rateDec), converted: false };
  }

  const getKgFactor = (u) => {
    if (u === 'BAG') {
      return bagWeightKg && toDecimal(bagWeightKg).gt(0) ? toDecimal(bagWeightKg) : null;
    }
    return UNIT_TO_KG_FACTOR[u] ? new Decimal(UNIT_TO_KG_FACTOR[u]) : null;
  };

  const fromKg = getKgFactor(rateUnit);
  const toKg = getKgFactor(lineUnit);
  if (!fromKg || !toKg) {
    return { rate: null, converted: false, error: 'Cannot convert rate unit without bagWeightKg' };
  }

  // ratePerLineUnit = ratePerRateUnit * (toKg / fromKg)
  const convertedRate = rateDec.times(toKg).div(fromKg);
  return {
    rate: convertedRate.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    converted: true,
    fromRateUnit: rateUnit,
    toLineUnit: lineUnit,
  };
}

function isBlankRow(cells) {
  if (!Array.isArray(cells) || cells.length === 0) return true;
  return cells.every((c) => {
    if (c === null || c === undefined) return true;
    if (typeof c === 'object' && (c.noCachedResult || c.formulaNoValue)) return false;
    return unwrapCellDisplayText(c).replace(/\u00A0/g, ' ').trim() === '';
  });
}

const SUMMARY_KEYWORD_RE = /^(?:grand\s+total|sub[\s-]*total|total\s+amount|total\s+weight|total\s+qty|total\s+quantity|page\s+total|net\s+total|kul\s+yog|kul\s+rakam|kul|yog|carried\s+forward|brought\s+forward|balance\s+c\/f|balance\s+b\/f|c\/f|b\/f)(?:\s*:)?$/i;

function isSummaryRow(cells, columnMapping = {}) {
  if (!Array.isArray(cells) || cells.length === 0) return false;
  const prodCol = columnMapping.productName;
  const vendCol = columnMapping.vendorName;
  const prodVal = prodCol !== undefined ? unwrapCellDisplayText(cells[prodCol]) : '';
  const vendVal = vendCol !== undefined ? unwrapCellDisplayText(cells[vendCol]) : '';

  for (let i = 0; i < Math.min(cells.length, 6); i += 1) {
    const val = unwrapCellValue(cells[i]);
    if (typeof val !== 'string') continue;
    const text = val.replace(/\u00A0/g, ' ').trim();
    if (!text) continue;
    if (SUMMARY_KEYWORD_RE.test(text)) {
      return true;
    }
    if (/^total$/i.test(text) && (!prodVal || /^total$/i.test(prodVal) || !vendVal || /^total$/i.test(vendVal))) {
      return true;
    }
  }
  return false;
}

function sanitizeFormulaCellText(rawInput) {
  const raw = unwrapCellValue(rawInput);
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object' && raw.noCachedResult) {
    return raw.formula ? `=${raw.formula}` : '';
  }
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).trim();
}

module.exports = {
  unwrapCellValue,
  unwrapCellDisplayText,
  normalizeDateValue,
  normalizeNumericValue,
  normalizeUnit,
  convertRateToLineUnit,
  isBlankRow,
  isSummaryRow,
  sanitizeFormulaCellText,
};
