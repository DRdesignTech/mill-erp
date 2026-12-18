const { PDFParse, PasswordException } = require('pdf-parse');
const { AppError } = require('../../utils/errors');
const { Decimal, toDecimal } = require('../../utils/money');
const { normalizeDateValue } = require('../imports/valueNormalizer');
const { extractBankReferences } = require('./bankReferenceExtractor');
const {
  parseBankAmountCell,
  parseRowsFromGrid,
  checkRunningBalanceContinuity,
  computeRowHash,
} = require('./bankStatementParser');

const LEADING_DATE_RE = /^\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{1,2}[-\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[-\s]\d{2,4}|\d{4}-\d{2}-\d{2})\b(.*)$/i;
const TRAILING_AMOUNT_TOKEN_RE = /(?:₹|INR|Rs\.?)?\s*(?:\(?\d{1,3}(?:,\d{2,3})*\.\d{2}\)?)(?:\s*(?:Cr|Dr))?/gi;
const SKIP_PDF_LINE_RE = /^(?:page\s+\d+\s+of\s+\d+|--\s*\d+\s+of\s+\d+\s*--|statement\s+of\s+account|account\s+(?:number|no|summary)|ifsc|branch|currency|opening\s+balance|closing\s+balance|brought\s+forward|carried\s+forward)/i;

const BANK_PDF_PROFILES = [
  { name: 'SBI', match: /\b(?:state bank of india|sbi|sbin0)/i, dateFormatHint: 'DMY' },
  { name: 'HDFC', match: /\b(?:hdfc bank|hdfc0)/i, dateFormatHint: 'DMY' },
  { name: 'ICICI', match: /\b(?:icici bank|icic0)/i, dateFormatHint: 'DMY' },
  { name: 'AXIS', match: /\b(?:axis bank|utib0)/i, dateFormatHint: 'DMY' },
  { name: 'GENERIC', match: /.*/, dateFormatHint: 'DMY' },
];

function detectPdfBankProfile(fullText = '', bankName = '') {
  const haystack = `${bankName || ''} ${fullText.slice(0, 1500)}`;
  for (const prof of BANK_PDF_PROFILES) {
    if (prof.match.test(haystack)) return prof;
  }
  return BANK_PDF_PROFILES[BANK_PDF_PROFILES.length - 1];
}

function parseOpeningClosingBanner(lines) {
  let openingBalance = null;
  let closingBalance = null;
  for (const line of lines) {
    const opMatch = line.match(/opening\s+balance[:\s\-]*([₹INRRs.,\d()\- ]+(?:\s*(?:Cr|Dr))?)/i);
    if (opMatch && openingBalance === null) {
      const p = parseBankAmountCell(opMatch[1]);
      if (!p.empty && !p.error) openingBalance = p.suffixSide === 'DR' ? p.abs.negated() : p.decimal;
    }
    const clMatch = line.match(/closing\s+balance[:\s\-]*([₹INRRs.,\d()\- ]+(?:\s*(?:Cr|Dr))?)/i);
    if (clMatch) {
      const p = parseBankAmountCell(clMatch[1]);
      if (!p.empty && !p.error) closingBalance = p.suffixSide === 'DR' ? p.abs.negated() : p.decimal;
    }
  }
  return { openingBalance, closingBalance };
}

/**
 * Fallback parser for single-spaced bank statement text lines extracted from digital PDFs.
 * Format examples:
 *   05/08/2026  NEFT/SBINR22026...  CR  50,000.00  1,50,000.00
 *   06/08/2026  UPI/Payment         18,500.00  Dr  1,31,500.00
 *   07/08/2026  Bank Charges        250.00         1,31,250.00 (DR/CR deduced or verified vs running balance)
 */
function parseDateLeadingPdfLines(rawLines, { companyBankAccountId, profile }) {
  const banner = parseOpeningClosingBanner(rawLines);
  const grouped = [];

  for (const rawLine of rawLines) {
    const trimmed = String(rawLine || '').replace(/\u00A0/g, ' ').trim();
    if (!trimmed) continue;
    if (SKIP_PDF_LINE_RE.test(trimmed)) continue;

    const dm = trimmed.match(LEADING_DATE_RE);
    if (dm) {
      const dateRes = normalizeDateValue(dm[1], { dateFormatHint: profile.dateFormatHint });
      if (!dateRes.empty && !dateRes.errorCode) {
        grouped.push({
          rawLine: trimmed,
          txnDate: dateRes.value,
          rest: dm[2].trim(),
        });
        continue;
      }
    }

    if (grouped.length > 0 && !/^(?:date\s+narration|txn\s+date|particulars\s+debit)/i.test(trimmed)) {
      // Continuation line of previous transaction narration
      grouped[grouped.length - 1].rest = `${grouped[grouped.length - 1].rest} ${trimmed}`.trim();
      grouped[grouped.length - 1].rawLine = `${grouped[grouped.length - 1].rawLine}\n${trimmed}`;
    }
  }

  if (grouped.length === 0) {
    return { rows: [], balanceCheck: { passed: false, message: 'No transaction lines recognized in PDF' }, banner, parseErrors: [] };
  }

  const prelimRows = [];
  const parseErrors = [];

  for (let i = 0; i < grouped.length; i += 1) {
    const item = grouped[i];
    const matches = [...item.rest.matchAll(TRAILING_AMOUNT_TOKEN_RE)];
    if (matches.length === 0) {
      parseErrors.push({ rowNumber: i + 1, message: 'No numeric amount found on PDF row' });
      continue;
    }

    // Separate narration text (everything before the first trailing amount token near end of line)
    const firstAmtIdx = matches.length >= 2 ? matches[matches.length - 2].index : matches[0].index;
    const descPart = item.rest.slice(0, firstAmtIdx).replace(/\b(CR|DR)\b\s*$/i, '').trim() || item.rest;

    // Extract money tokens from the end (1: amount; 2: amount + balance; 3: debit, credit, balance)
    let debit = new Decimal(0);
    let credit = new Decimal(0);
    let runningBalance = null;
    let ambiguousAmount = null;
    let explicitSide = null;

    const sideHintMatch = item.rest.match(/\b(CR|DR)\b/i);
    if (sideHintMatch) {
      explicitSide = sideHintMatch[1].toUpperCase();
    }

    const parsedTokens = matches
      .slice(-3)
      .map((m) => ({ raw: m[0], parsed: parseBankAmountCell(m[0]), idx: m.index }))
      .filter((t) => !t.parsed.empty && !t.parsed.error);

    if (parsedTokens.length === 1) {
      ambiguousAmount = parsedTokens[0].parsed.abs;
      if (parsedTokens[0].parsed.suffixSide) explicitSide = parsedTokens[0].parsed.suffixSide;
    } else if (parsedTokens.length === 2) {
      ambiguousAmount = parsedTokens[0].parsed.abs;
      if (parsedTokens[0].parsed.suffixSide) explicitSide = parsedTokens[0].parsed.suffixSide;
      const balTok = parsedTokens[1].parsed;
      runningBalance = balTok.suffixSide === 'DR' ? balTok.abs.negated() : balTok.decimal;
    } else if (parsedTokens.length >= 3) {
      const drTok = parsedTokens[0].parsed;
      const crTok = parsedTokens[1].parsed;
      const balTok = parsedTokens[2].parsed;
      runningBalance = balTok.suffixSide === 'DR' ? balTok.abs.negated() : balTok.decimal;
      if (drTok.abs.gt(0) && crTok.abs.isZero()) {
        debit = drTok.abs;
      } else if (crTok.abs.gt(0) && drTok.abs.isZero()) {
        credit = crTok.abs;
      } else {
        ambiguousAmount = drTok.abs.gt(0) ? drTok.abs : crTok.abs;
      }
    }

    prelimRows.push({
      rowNumber: prelimRows.length + 1,
      txnDate: item.txnDate,
      description: descPart.replace(/\s+/g, ' ').trim(),
      rawLine: item.rawLine,
      debit,
      credit,
      runningBalance,
      ambiguousAmount,
      explicitSide,
    });
  }

  // Resolve any ambiguous debit/credit directions cleanly using explicit labels or running balance deltas
  let prevBal = banner.openingBalance;
  const rows = [];
  for (let i = 0; i < prelimRows.length; i += 1) {
    const r = prelimRows[i];
    let debit = r.debit;
    let credit = r.credit;

    if (debit.isZero() && credit.isZero() && r.ambiguousAmount && r.ambiguousAmount.gt(0)) {
      if (r.explicitSide === 'DR') {
        debit = r.ambiguousAmount;
      } else if (r.explicitSide === 'CR') {
        credit = r.ambiguousAmount;
      } else if (prevBal !== null && r.runningBalance !== null) {
        const delta = r.runningBalance.minus(prevBal);
        if (delta.gt(0)) credit = r.ambiguousAmount;
        else debit = r.ambiguousAmount;
      } else {
        // Look ahead to next row if chronological
        const nextRow = prelimRows[i + 1];
        if (nextRow && r.runningBalance !== null && nextRow.runningBalance !== null) {
          // Heuristic: default debit if narration mentions withdrawal/charges else credit
          if (/\b(?:WITHDRAWAL|DR|PAID|CHARGES|NEFT\s+OUT)\b/i.test(r.description)) debit = r.ambiguousAmount;
          else credit = r.ambiguousAmount;
        } else {
          debit = r.ambiguousAmount;
        }
      }
    }

    if (r.runningBalance !== null) {
      prevBal = r.runningBalance;
    }

    if (debit.isZero() && credit.isZero()) continue;
    const amount = debit.gt(0) ? debit : credit;
    const direction = debit.gt(0) ? 'DR' : 'CR';
    const extractedRefs = extractBankReferences(r.description, '');

    rows.push({
      rowNumber: rows.length + 1,
      txnDate: r.txnDate,
      valueDate: null,
      description: r.description,
      rawReference: extractedRefs.utrs[0] || extractedRefs.rrns[0] || extractedRefs.chequeNumbers[0] || null,
      debit: debit.toDecimalPlaces(2),
      credit: credit.toDecimalPlaces(2),
      runningBalance: r.runningBalance !== null ? r.runningBalance.toDecimalPlaces(2) : null,
      amount: amount.toDecimalPlaces(2),
      direction,
      rawData: { rawPdfLine: r.rawLine },
      extractedRefs,
      rowHash: computeRowHash({
        companyBankAccountId,
        txnDate: r.txnDate,
        debit,
        credit,
        description: r.description,
        runningBalance: r.runningBalance,
        seqIdx: rows.length + 1,
      }),
    });
  }

  const balanceCheck = checkRunningBalanceContinuity(rows, banner.openingBalance);
  return {
    rows,
    balanceCheck,
    banner,
    parseErrors,
  };
}

/**
 * Parses a digital text-based bank statement PDF buffer.
 * Refuses scanned/image-only PDFs (PDF_SCANNED_UNSUPPORTED) and encrypted PDFs lacking valid password (PDF_PASSWORD_REQUIRED).
 * Never logs or persists passwords or statement row data.
 */
async function parseBankStatementPdf(pdfBuffer, { companyBankAccountId, bankName = '', password = null } = {}) {
  const loadParams = {
    data: new Uint8Array(pdfBuffer),
    verbosity: 0,
    ...(password ? { password: String(password) } : {}),
  };

  let parser;
  let textResult;
  try {
    parser = new PDFParse(loadParams);
    textResult = await parser.getText({
      lineEnforce: true,
      cellSeparator: '\t',
      cellThreshold: 8,
    });
  } catch (err) {
    const isPasswordErr =
      err instanceof PasswordException ||
      err?.name === 'PasswordException' ||
      /password/i.test(err?.message || '');
    if (isPasswordErr) {
      throw new AppError(
        'PDF_PASSWORD_REQUIRED',
        'PDF statement is password-protected or the supplied password is incorrect'
      );
    }
    throw new AppError('VALIDATION_ERROR', `Failed to read PDF document: ${err?.message || 'Unknown PDF error'}`);
  } finally {
    if (parser) {
      await parser.destroy().catch(() => {});
    }
  }

  const fullText = String(textResult?.text || '');
  const nonWsChars = fullText.replace(/\s+/g, '').length;
  const pageCount = Math.max(1, textResult?.total || 1);
  if (nonWsChars < 40 || nonWsChars / pageCount < 15) {
    throw new AppError(
      'PDF_SCANNED_UNSUPPORTED',
      'PDF contains no extractable text (scanned/image PDFs are unsupported; please upload Excel/CSV or digital PDF)'
    );
  }

  const profile = detectPdfBankProfile(fullText, bankName);
  const rawLines = fullText.split(/\r?\n/);

  // Try tab-delimited structured grid first if PDF preserved tabular columns cleanly
  const tabGrid = rawLines
    .filter((l) => l.includes('\t'))
    .map((l) => l.split('\t').map((cell) => ({ rawValue: cell.trim(), displayText: cell.trim() })));

  if (tabGrid.length >= 2) {
    const gridRes = parseRowsFromGrid(tabGrid, {
      companyBankAccountId,
      dateFormatHint: profile.dateFormatHint,
    });
    if (!gridRes.needsMapping && gridRes.rows.length > 0) {
      return {
        ...gridRes,
        headerInfo: { ...gridRes.headerInfo, sourceFormat: 'PDF_TAB_GRID', profile: profile.name },
        formatNeedsReview: gridRes.balanceCheck?.passed === false || (gridRes.parseErrors || []).length > 0,
      };
    }
  }

  // Fallback to text-line transaction extractor with strict running-balance continuity check
  const parsed = parseDateLeadingPdfLines(rawLines, { companyBankAccountId, profile });
  if (parsed.rows.length === 0) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Could not extract transaction rows from PDF statement; export Excel or CSV from internet banking'
    );
  }

  const chronological = parsed.balanceCheck.direction === 'DESC' ? [...parsed.rows].reverse() : parsed.rows;
  const firstRow = chronological[0] || null;
  const lastRow = chronological[chronological.length - 1] || null;

  let openingBalance = parsed.banner.openingBalance;
  if (openingBalance === null && firstRow?.runningBalance !== null) {
    openingBalance = toDecimal(firstRow.runningBalance)
      .plus(firstRow.debit)
      .minus(firstRow.credit)
      .toDecimalPlaces(2);
  }
  let closingBalance = parsed.banner.closingBalance;
  if (closingBalance === null && lastRow?.runningBalance !== null) {
    closingBalance = toDecimal(lastRow.runningBalance).toDecimalPlaces(2);
  }

  const periodFrom = chronological.reduce((min, r) => (!min || r.txnDate < min ? r.txnDate : min), null);
  const periodTo = chronological.reduce((max, r) => (!max || r.txnDate > max ? r.txnDate : max), null);

  return {
    needsMapping: false,
    headerInfo: {
      sourceFormat: 'PDF_TEXT_LINES',
      profile: profile.name,
      direction: parsed.balanceCheck.direction,
    },
    rows: parsed.rows,
    parseErrors: parsed.parseErrors,
    balanceCheck: parsed.balanceCheck,
    openingBalance,
    closingBalance,
    periodFrom,
    periodTo,
    formatNeedsReview: parsed.balanceCheck?.passed === false || parsed.parseErrors.length > 0,
  };
}

module.exports = {
  parseBankStatementPdf,
};
