const crypto = require('crypto');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { convertXlsBufferToXlsx } = require('../imports/spreadsheetSafety');
const {
  readXlsxWorkbookStreaming,
  readCsvSpreadsheet,
} = require('../imports/spreadsheetReader');
const {
  unwrapCellDisplayText,
  unwrapCellValue,
  normalizeDateValue,
  normalizeNumericValue,
  isBlankRow,
  sanitizeFormulaCellText,
} = require('../imports/valueNormalizer');
const { extractBankReferences } = require('./bankReferenceExtractor');

const BANK_HEADER_SYNONYMS = {
  txnDate: [
    'date', 'txn date', 'transaction date', 'tran date', 'post date', 'posting date', 'dt',
    'value/txn date', 'trans date',
  ],
  valueDate: ['value date', 'val date', 'value dt'],
  description: [
    'narration', 'particulars', 'description', 'remarks', 'transaction remarks', 'details',
    'transaction details', 'tran particulars', 'memo', 'narration/remarks',
  ],
  reference: [
    'chq/ref no', 'ref no', 'reference', 'cheque no', 'chq no', 'ref no./cheque no', 'utr',
    'instrument no', 'reference number', 'ref/chq no', 'txn ref', 'tran id',
  ],
  debit: [
    'debit', 'withdrawal', 'withdrawal amt', 'withdrawal amt.', 'dr', 'debit amount',
    'withdrawals', 'paid out', 'dr amount', 'amount debited',
  ],
  credit: [
    'credit', 'deposit', 'deposit amt', 'deposit amt.', 'cr', 'credit amount',
    'deposits', 'paid in', 'cr amount', 'amount credited',
  ],
  amount: ['amount', 'txn amount', 'transaction amount', 'amt', 'amount (inr)'],
  drCr: ['dr/cr', 'cr/dr', 'type', 'txn type', 'd/c', 'c/d'],
  runningBalance: ['balance', 'closing balance', 'running balance', 'bal', 'available balance', 'balance (inr)'],
};

const BANK_SKIP_KEYWORD_RE = /^(?:opening\s+balance|closing\s+balance|total|page\s+total|carried\s+forward|brought\s+forward|statement\s+summary|grand\s+total|account\s+summary|end\s+of\s+statement)\b/i;

function normalizeHeaderToken(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[._/\-():*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchHeaderField(headerText) {
  const norm = normalizeHeaderToken(headerText);
  if (!norm) return null;
  for (const [field, synonyms] of Object.entries(BANK_HEADER_SYNONYMS)) {
    if (synonyms.includes(norm)) return field;
  }
  // Partial / contains heuristics for compound bank labels (e.g. "withdrawal amt (inr)")
  for (const [field, synonyms] of Object.entries(BANK_HEADER_SYNONYMS)) {
    if (synonyms.some((syn) => syn.length >= 4 && norm.includes(syn))) {
      return field;
    }
  }
  return null;
}

function detectBankHeaderRow(rows, template = null, maxScan = 35) {
  if (template?.columnMapping && template.headerRowIndex !== null && template.headerRowIndex !== undefined) {
    const idx = template.headerRowIndex;
    if (rows[idx]) {
      const mapping = { ...template.columnMapping };
      return {
        headerRowIndex: idx,
        columnMapping: mapping,
        headers: rows[idx].map((c) => unwrapCellDisplayText(c)),
        confidence: 100,
        confident: Boolean(mapping.txnDate !== undefined && (mapping.debit !== undefined || mapping.credit !== undefined || mapping.amount !== undefined)),
      };
    }
  }

  let best = null;
  const scanLimit = Math.min(rows.length, maxScan);
  for (let i = 0; i < scanLimit; i += 1) {
    const row = rows[i];
    if (!row || isBlankRow(row)) continue;

    const colMap = {};
    const matchedFields = new Set();
    for (let c = 0; c < row.length; c += 1) {
      const txt = unwrapCellDisplayText(row[c]);
      if (!txt || txt.length > 60) continue;
      const field = matchHeaderField(txt);
      if (field && colMap[field] === undefined) {
        colMap[field] = c;
        matchedFields.add(field);
      }
    }

    const hasDate = colMap.txnDate !== undefined;
    const hasMoney = (colMap.debit !== undefined && colMap.credit !== undefined) || colMap.amount !== undefined;
    const score = matchedFields.size * 10 + (hasDate ? 25 : 0) + (hasMoney ? 30 : 0) + (colMap.description !== undefined ? 15 : 0);

    if (!best || score > best.score) {
      best = {
        headerRowIndex: i,
        columnMapping: colMap,
        headers: row.map((c) => unwrapCellDisplayText(c)),
        score,
        matchedCount: matchedFields.size,
      };
    }
  }

  if (!best || best.matchedCount < 2) {
    return null;
  }

  // Apply template column overrides by header name if header index shifted slightly
  if (template?.columnMapping) {
    Object.assign(best.columnMapping, template.columnMapping);
  }

  const hasDate = best.columnMapping.txnDate !== undefined;
  const hasMoney =
    best.columnMapping.debit !== undefined ||
    best.columnMapping.credit !== undefined ||
    best.columnMapping.amount !== undefined;

  return {
    ...best,
    confident: Boolean(hasDate && hasMoney),
  };
}

/**
 * Parses Indian/Western bank amounts with optional Cr/Dr suffixes, parentheses, and Rs./INR prefixes.
 */
function parseBankAmountCell(rawCell) {
  const raw = unwrapCellValue(rawCell);
  if (raw === null || raw === undefined) return { empty: true };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { error: 'Invalid numeric amount' };
    const dec = new Decimal(String(raw)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return { empty: false, decimal: dec, abs: dec.abs(), suffixSide: null };
  }

  const text = String(raw).replace(/\u00A0/g, ' ').trim();
  if (!text || text === '-' || text === '--' || text.toLowerCase() === 'nil') {
    return { empty: true };
  }

  let suffixSide = null;
  let cleaned = text;
  const sideMatch = cleaned.match(/\b(CR|DR|CREDIT|DEBIT)\b\.?$/i);
  if (sideMatch) {
    suffixSide = sideMatch[1].toUpperCase().startsWith('C') ? 'CR' : 'DR';
    cleaned = cleaned.slice(0, sideMatch.index).trim();
  }

  const numRes = normalizeNumericValue(cleaned, { allowZero: true, allowNegative: true, decimalPlaces: 2 });
  if (numRes.errorCode) {
    return { error: numRes.message };
  }
  if (numRes.empty) return { empty: true };

  return {
    empty: false,
    decimal: numRes.decimal,
    abs: numRes.decimal.abs(),
    suffixSide,
  };
}

function isRepeatedHeaderRow(cells, detection) {
  const dateText = normalizeHeaderToken(unwrapCellDisplayText(cells[detection.columnMapping.txnDate]));
  if (dateText && BANK_HEADER_SYNONYMS.txnDate.includes(dateText)) return true;
  if (detection.columnMapping.description !== undefined) {
    const descText = normalizeHeaderToken(unwrapCellDisplayText(cells[detection.columnMapping.description]));
    if (descText && BANK_HEADER_SYNONYMS.description.includes(descText) && dateText === 'date') return true;
  }
  return false;
}

function detectBannerBalances(rowsBeforeHeader, rowsAfter) {
  let openingBalance = null;
  let closingBalance = null;

  const scan = (rowList) => {
    for (const r of rowList) {
      if (!r) continue;
      const joined = r.map((c) => unwrapCellDisplayText(c)).join(' ').trim();
      if (!joined) continue;

      const opMatch = joined.match(/opening\s+balance[:\s\-]*([₹INRRs.,\d()\- ]+(?:\s*(?:Cr|Dr))?)/i);
      if (opMatch && openingBalance === null) {
        const parsed = parseBankAmountCell(opMatch[1]);
        if (!parsed.empty && !parsed.error) {
          openingBalance = parsed.suffixSide === 'DR' ? parsed.abs.negated() : parsed.decimal;
        }
      }
      const clMatch = joined.match(/closing\s+balance[:\s\-]*([₹INRRs.,\d()\- ]+(?:\s*(?:Cr|Dr))?)/i);
      if (clMatch) {
        const parsed = parseBankAmountCell(clMatch[1]);
        if (!parsed.empty && !parsed.error) {
          closingBalance = parsed.suffixSide === 'DR' ? parsed.abs.negated() : parsed.decimal;
        }
      }
    }
  };

  scan(rowsBeforeHeader);
  scan(rowsAfter);
  return { openingBalance, closingBalance };
}

function computeRowHash({ companyBankAccountId, txnDate, debit, credit, description, runningBalance, seqIdx }) {
  const canonical = [
    companyBankAccountId,
    txnDate,
    formatMoney(debit),
    formatMoney(credit),
    String(description || '').replace(/\s+/g, ' ').trim().toUpperCase(),
    runningBalance !== null ? formatMoney(runningBalance) : `SEQ:${seqIdx}`,
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Validates running balance continuity across chronological rows (supporting ascending or descending order).
 */
function checkRunningBalanceContinuity(rows, openingBalance = null) {
  const withBal = rows.filter((r) => r.runningBalance !== null && r.runningBalance !== undefined);
  if (withBal.length < 2) {
    return { passed: true, direction: 'UNKNOWN', message: null, breaks: [] };
  }

  const checkOrder = (orderedRows) => {
    const breaks = [];
    for (let i = 1; i < orderedRows.length; i += 1) {
      const prev = orderedRows[i - 1];
      const curr = orderedRows[i];
      if (prev.runningBalance === null || curr.runningBalance === null) continue;
      const expected = toDecimal(prev.runningBalance)
        .minus(toDecimal(curr.debit))
        .plus(toDecimal(curr.credit))
        .toDecimalPlaces(2);
      const actual = toDecimal(curr.runningBalance).toDecimalPlaces(2);
      if (expected.minus(actual).abs().gt(new Decimal('0.01'))) {
        breaks.push({ rowNumber: curr.rowNumber, expected: formatMoney(expected), actual: formatMoney(actual) });
      }
    }
    return breaks;
  };

  const ascBreaks = checkOrder(rows);
  if (ascBreaks.length === 0) {
    if (openingBalance !== null && rows[0].runningBalance !== null) {
      const firstExp = toDecimal(openingBalance).minus(rows[0].debit).plus(rows[0].credit).toDecimalPlaces(2);
      if (firstExp.minus(rows[0].runningBalance).abs().gt(new Decimal('0.01'))) {
        return {
          passed: false,
          direction: 'ASC',
          message: `BALANCE_BREAK at first row #${rows[0].rowNumber}: opening + net movement does not match first running balance`,
          breaks: [{ rowNumber: rows[0].rowNumber }],
        };
      }
    }
    return { passed: true, direction: 'ASC', message: null, breaks: [] };
  }

  const reversed = [...rows].reverse();
  const descBreaks = checkOrder(reversed);
  if (descBreaks.length === 0) {
    if (openingBalance !== null && reversed[0].runningBalance !== null) {
      const firstExp = toDecimal(openingBalance).minus(reversed[0].debit).plus(reversed[0].credit).toDecimalPlaces(2);
      if (firstExp.minus(reversed[0].runningBalance).abs().gt(new Decimal('0.01'))) {
        return {
          passed: false,
          direction: 'DESC',
          message: `BALANCE_BREAK at chronological first row #${reversed[0].rowNumber}`,
          breaks: [{ rowNumber: reversed[0].rowNumber }],
        };
      }
    }
    return { passed: true, direction: 'DESC', message: null, breaks: [] };
  }

  const chosen = ascBreaks.length <= descBreaks.length ? ascBreaks : descBreaks;
  return {
    passed: false,
    direction: ascBreaks.length <= descBreaks.length ? 'ASC' : 'DESC',
    message: `BALANCE_BREAK detected at ${chosen.length} row(s), starting at row #${chosen[0].rowNumber}`,
    breaks: chosen.slice(0, 10),
  };
}

/**
 * Parses XLSX/XLS/CSV raw rows into structured normalized bank statement rows.
 */
async function readRawSpreadsheetRows(buffer, format, maxRowsPerFile = 25000) {
  let workingBuffer = buffer;
  let workingFormat = format;
  if (format === 'XLS') {
    workingBuffer = await convertXlsBufferToXlsx(buffer);
    workingFormat = 'XLSX';
  }

  const readerSettings = {
    maxSheetsPerFile: 5,
    maxRowsPerFile,
    maxColumnsPerSheet: 60,
    maxUncompressedMb: 100,
  };

  const result = workingFormat === 'CSV'
    ? await readCsvSpreadsheet(workingBuffer, readerSettings)
    : await readXlsxWorkbookStreaming(workingBuffer, readerSettings);

  const visibleSheet = result.worksheets.find((s) => !s.isHidden) || result.worksheets[0];
  const gridRows = (visibleSheet?.rows || []).map((r) => r.cells);

  return {
    rows: gridRows,
    date1904: Boolean(result.date1904),
    sheetName: visibleSheet?.sheetName || 'Sheet1',
  };
}

function parseRowsFromGrid(gridRows, { date1904 = false, companyBankAccountId, template = null, dateFormatHint = 'DMY' } = {}) {
  const detection = detectBankHeaderRow(gridRows, template);
  if (!detection || !detection.confident) {
    return {
      needsMapping: true,
      headerInfo: {
        headerRowIndex: detection?.headerRowIndex ?? null,
        headers: detection?.headers || [],
        columnMapping: detection?.columnMapping || {},
        sampleRows: gridRows.slice(0, 10).map((r) => (r || []).map((c) => sanitizeFormulaCellText(c))),
      },
      rows: [],
      warnings: [],
    };
  }

  const { headerRowIndex, columnMapping, headers } = detection;
  const effectiveDateHint = template?.dateFormat || dateFormatHint || 'DMY';
  const rowsBefore = gridRows.slice(0, headerRowIndex);
  const tailScan = gridRows.slice(Math.max(headerRowIndex + 1, gridRows.length - 10));
  const banner = detectBannerBalances(rowsBefore, tailScan);

  const parsedRows = [];
  const parseErrors = [];

  for (let idx = headerRowIndex + 1; idx < gridRows.length; idx += 1) {
    const cells = gridRows[idx];
    if (!cells || isBlankRow(cells)) continue;
    if (isRepeatedHeaderRow(cells, detection)) continue;

    const firstFewJoined = cells.slice(0, 4).map((c) => unwrapCellDisplayText(c)).join(' ').trim();
    if (BANK_SKIP_KEYWORD_RE.test(firstFewJoined)) continue;

    const dateRes = columnMapping.txnDate !== undefined
      ? normalizeDateValue(cells[columnMapping.txnDate], { date1904, dateFormatHint: effectiveDateHint })
      : { empty: true };
    const valueDateRes = columnMapping.valueDate !== undefined
      ? normalizeDateValue(cells[columnMapping.valueDate], { date1904, dateFormatHint: effectiveDateHint })
      : { empty: true };

    const rawDesc = columnMapping.description !== undefined
      ? sanitizeFormulaCellText(cells[columnMapping.description])
      : '';
    const rawRef = columnMapping.reference !== undefined
      ? sanitizeFormulaCellText(cells[columnMapping.reference])
      : '';

    const drParsed = columnMapping.debit !== undefined ? parseBankAmountCell(cells[columnMapping.debit]) : { empty: true };
    const crParsed = columnMapping.credit !== undefined ? parseBankAmountCell(cells[columnMapping.credit]) : { empty: true };
    const amtParsed = columnMapping.amount !== undefined ? parseBankAmountCell(cells[columnMapping.amount]) : { empty: true };
    const drCrRaw = columnMapping.drCr !== undefined ? unwrapCellDisplayText(cells[columnMapping.drCr]).toUpperCase() : '';
    const balParsed = columnMapping.runningBalance !== undefined ? parseBankAmountCell(cells[columnMapping.runningBalance]) : { empty: true };

    // Multi-line narration continuation row: no date and no amounts -> append to previous transaction description
    const hasNoAmount =
      (drParsed.empty || drParsed.abs?.isZero()) &&
      (crParsed.empty || crParsed.abs?.isZero()) &&
      (amtParsed.empty || amtParsed.abs?.isZero());
    if (dateRes.empty && hasNoAmount && rawDesc && parsedRows.length > 0) {
      const prev = parsedRows[parsedRows.length - 1];
      prev.description = `${prev.description} ${rawDesc}`.replace(/\s+/g, ' ').trim();
      prev.extractedRefs = extractBankReferences(prev.description, prev.rawReference);
      continue;
    }

    if (dateRes.empty || dateRes.errorCode) {
      if (!hasNoAmount) {
        parseErrors.push({ rowNumber: idx + 1, field: 'txnDate', message: dateRes.message || 'Missing transaction date' });
      }
      continue;
    }

    let debit = new Decimal(0);
    let credit = new Decimal(0);

    if (columnMapping.debit !== undefined || columnMapping.credit !== undefined) {
      if (!drParsed.empty && !drParsed.error) debit = drParsed.abs;
      if (!crParsed.empty && !crParsed.error) credit = crParsed.abs;
    } else if (!amtParsed.empty && !amtParsed.error) {
      let side = amtParsed.suffixSide;
      if (!side && drCrRaw) {
        if (drCrRaw === 'CR' || drCrRaw === 'C' || drCrRaw.startsWith('CREDIT') || drCrRaw.startsWith('DEP')) side = 'CR';
        else if (drCrRaw === 'DR' || drCrRaw === 'D' || drCrRaw.startsWith('DEBIT') || drCrRaw.startsWith('WITH')) side = 'DR';
      }
      if (!side) {
        side = amtParsed.decimal.lt(0) ? 'DR' : 'CR';
      }
      if (side === 'DR') debit = amtParsed.abs;
      else credit = amtParsed.abs;
    }

    if (debit.isZero() && credit.isZero()) {
      continue; // Non-financial annotation row
    }
    if (debit.gt(0) && credit.gt(0)) {
      parseErrors.push({ rowNumber: idx + 1, field: 'amount', message: 'Both debit and credit cannot be positive on one row' });
      continue;
    }

    let runningBalance = null;
    if (!balParsed.empty && !balParsed.error) {
      runningBalance = balParsed.suffixSide === 'DR' ? balParsed.abs.negated() : balParsed.decimal;
    }

    const description = rawDesc || rawRef || '(No narration)';
    const extractedRefs = extractBankReferences(description, rawRef);
    const amount = debit.gt(0) ? debit : credit;
    const direction = debit.gt(0) ? 'DR' : 'CR';

    const rawDataObj = {};
    for (let c = 0; c < headers.length; c += 1) {
      const hName = headers[c] || `col_${c + 1}`;
      rawDataObj[hName] = sanitizeFormulaCellText(cells[c]);
    }

    const seqNum = parsedRows.length + 1;
    parsedRows.push({
      rowNumber: seqNum,
      sourceRowNumber: idx + 1,
      txnDate: dateRes.value,
      valueDate: !valueDateRes.empty && !valueDateRes.errorCode ? valueDateRes.value : null,
      description,
      rawReference: rawRef || null,
      debit: debit.toDecimalPlaces(2),
      credit: credit.toDecimalPlaces(2),
      runningBalance: runningBalance !== null ? runningBalance.toDecimalPlaces(2) : null,
      amount: amount.toDecimalPlaces(2),
      direction,
      rawData: rawDataObj,
      extractedRefs,
    });
  }

  // Finalize hashes (after any multi-line continuations) and balance continuity
  const duplicateSeen = new Set();
  for (let i = 0; i < parsedRows.length; i += 1) {
    const r = parsedRows[i];
    r.rowHash = computeRowHash({
      companyBankAccountId,
      txnDate: r.txnDate,
      debit: r.debit,
      credit: r.credit,
      description: r.description,
      runningBalance: r.runningBalance,
      seqIdx: r.rowNumber,
    });
    if (duplicateSeen.has(r.rowHash)) {
      r.isDuplicateWithinFile = true;
    }
    duplicateSeen.add(r.rowHash);
  }

  const balanceCheck = checkRunningBalanceContinuity(parsedRows, banner.openingBalance);
  const chronological = balanceCheck.direction === 'DESC' ? [...parsedRows].reverse() : parsedRows;
  const firstRow = chronological[0] || null;
  const lastRow = chronological[chronological.length - 1] || null;

  let derivedOpening = banner.openingBalance;
  if (derivedOpening === null && firstRow && firstRow.runningBalance !== null) {
    derivedOpening = toDecimal(firstRow.runningBalance)
      .plus(firstRow.debit)
      .minus(firstRow.credit)
      .toDecimalPlaces(2);
  }
  let derivedClosing = banner.closingBalance;
  if (derivedClosing === null && lastRow && lastRow.runningBalance !== null) {
    derivedClosing = toDecimal(lastRow.runningBalance).toDecimalPlaces(2);
  }

  const periodFrom = chronological.reduce((min, r) => (!min || r.txnDate < min ? r.txnDate : min), null);
  const periodTo = chronological.reduce((max, r) => (!max || r.txnDate > max ? r.txnDate : max), null);

  return {
    needsMapping: false,
    headerInfo: {
      headerRowIndex,
      headers,
      columnMapping,
      direction: balanceCheck.direction,
    },
    rows: parsedRows,
    parseErrors,
    balanceCheck,
    openingBalance: derivedOpening,
    closingBalance: derivedClosing,
    periodFrom,
    periodTo,
  };
}

module.exports = {
  BANK_HEADER_SYNONYMS,
  readRawSpreadsheetRows,
  parseRowsFromGrid,
  detectBankHeaderRow,
  parseBankAmountCell,
  checkRunningBalanceContinuity,
  computeRowHash,
};
