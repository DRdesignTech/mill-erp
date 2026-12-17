const { DEFAULT_IMPORT_SYNONYMS, normalizeHeaderText } = require('../../utils/importSynonyms');

const MAX_HEADER_SCAN_ROWS = 30;

function columnIndexToLetter(colIndex) {
  let n = colIndex + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s || 'A';
}

function buildSynonymMap(dbSynonyms = []) {
  const map = new Map();
  const combined = [
    ...(Array.isArray(dbSynonyms) ? dbSynonyms : []),
    ...DEFAULT_IMPORT_SYNONYMS,
  ];
  for (const item of combined) {
    const norm = normalizeHeaderText(item.synonym);
    if (!norm) continue;
    if (!map.has(norm)) {
      map.set(norm, { fieldKey: item.fieldKey, exact: true, synonym: norm });
    }
  }
  return map;
}

function bigrams(str) {
  const s = ` ${str} `;
  const set = [];
  for (let i = 0; i < s.length - 1; i += 1) {
    set.push(s.slice(i, i + 2));
  }
  return set;
}

function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const bgA = bigrams(a);
  const bgB = bigrams(b);
  const counts = new Map();
  for (const g of bgB) {
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  let matches = 0;
  for (const g of bgA) {
    const c = counts.get(g) || 0;
    if (c > 0) {
      matches += 1;
      counts.set(g, c - 1);
    }
  }
  return (2 * matches) / (bgA.length + bgB.length);
}

function cellText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && !(val instanceof Date)) {
    if (val.noCachedResult || val.formulaNoValue) return '';
    if ('displayText' in val) return String(val.displayText ?? '').trim();
    if ('rawValue' in val) {
      return val.rawValue === null || val.rawValue === undefined || val.rawValue instanceof Date
        ? ''
        : String(val.rawValue).trim();
    }
  }
  if (val instanceof Date) return '';
  return String(val).trim();
}

function unwrapRawCell(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'object' && !(val instanceof Date) && ('rawValue' in val || 'formulaNoValue' in val)) {
    return val.rawValue !== undefined ? val.rawValue : null;
  }
  return val;
}

function looksLikeDataRow(cells) {
  if (!Array.isArray(cells)) return false;
  let numericOrDateCount = 0;
  for (const rawC of cells) {
    const c = unwrapRawCell(rawC);
    if (typeof c === 'number' || c instanceof Date) {
      numericOrDateCount += 1;
    } else if (typeof c === 'string') {
      const t = c.trim();
      if (/^[\d,]+\.\d{1,3}$/.test(t) || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(t)) {
        numericOrDateCount += 1;
      }
    }
  }
  return numericOrDateCount >= 2;
}

function matchHeaderCell(rawHeader, synonymMap) {
  const norm = normalizeHeaderText(rawHeader);
  if (!norm) return { exactField: null, suggestions: [] };

  const direct = synonymMap.get(norm);
  if (direct) {
    return { exactField: direct.fieldKey, suggestions: [{ fieldKey: direct.fieldKey, score: 1 }] };
  }

  // Try matching substring if header has parenthetical unit like "Rate (Per Qtl)" -> also check tokens
  const scoredByField = new Map();
  for (const [syn, entry] of synonymMap.entries()) {
    let score = diceSimilarity(norm, syn);
    if (norm.includes(syn) && syn.length >= 4) {
      score = Math.max(score, 0.85);
    }
    const prev = scoredByField.get(entry.fieldKey) || 0;
    if (score > prev) {
      scoredByField.set(entry.fieldKey, score);
    }
  }

  const suggestions = [...scoredByField.entries()]
    .filter(([, score]) => score >= 0.55)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([fieldKey, score]) => ({ fieldKey, score: Number(score.toFixed(2)) }));

  return { exactField: null, suggestions };
}

function inferRateUnitFromHeader(headerText) {
  const norm = normalizeHeaderText(headerText);
  if (!norm) return null;
  if (/\b(qtl|quintal|quintals)\b/.test(norm)) return 'QUINTAL';
  if (/\b(kg|kgs|kilogram|kilograms)\b/.test(norm)) return 'KG';
  if (/\b(ton|tons|tonne|tonnes|mt)\b/.test(norm)) return 'TON';
  if (/\b(bag|bags|bori|bora|katta)\b/.test(norm)) return 'BAG';
  return null;
}

function scoreHeaderCandidate(headerTexts, synonymMap, fallbackRow1Texts = null) {
  let score = 0;
  const mapping = {};
  const headerByField = {};
  const mappedFieldsPerCol = new Map();
  const suggestionsByCol = new Map();

  for (let c = 0; c < headerTexts.length; c += 1) {
    const raw = headerTexts[c];
    if (!raw) continue;
    let { exactField, suggestions } = matchHeaderCell(raw, synonymMap);
    if (!exactField && fallbackRow1Texts && fallbackRow1Texts[c]) {
      const fb = matchHeaderCell(fallbackRow1Texts[c], synonymMap);
      if (fb.exactField) {
        exactField = fb.exactField;
        suggestions = fb.suggestions;
      }
    }
    suggestionsByCol.set(c, suggestions);
    if (exactField && mapping[exactField] === undefined) {
      mapping[exactField] = c;
      headerByField[exactField] = raw;
      mappedFieldsPerCol.set(c, exactField);
      score += 1;
    }
  }

  return { score, mapping, headerByField, mappedFieldsPerCol, suggestionsByCol };
}

/**
 * Extracts key-value labels from title/header block rows above the table header.
 */
function extractHeaderBlock(rows, headerRowIdx, headerBlockLabels = {}) {
  const result = {
    vendorName: null,
    dateRaw: null,
    billNumber: null,
    foundLabels: {},
  };

  const labelGroups = {
    vendorName: new Set((headerBlockLabels.vendor || []).map(normalizeHeaderText)),
    dateRaw: new Set((headerBlockLabels.date || []).map(normalizeHeaderText)),
    billNumber: new Set((headerBlockLabels.billNumber || []).map(normalizeHeaderText)),
  };

  for (let i = 0; i < headerRowIdx; i += 1) {
    const cells = rows[i]?.cells || [];
    for (let c = 0; c < cells.length; c += 1) {
      const val = unwrapRawCell(cells[c]);
      if (val === null || val === undefined) continue;
      const text = typeof val === 'string' ? val.trim() : '';
      if (!text) continue;

      // Case 1: Inline "Label: Value" or "Label - Value" inside one cell
      const colonMatch = text.match(/^([^:]+):\s*(.+)$/);
      if (colonMatch) {
        const lblNorm = normalizeHeaderText(colonMatch[1]);
        const rhs = colonMatch[2].trim();
        for (const [key, set] of Object.entries(labelGroups)) {
          if (set.has(lblNorm) && !result[key] && rhs) {
            result[key] = rhs;
            result.foundLabels[key] = colonMatch[1].trim();
          }
        }
        continue;
      }

      // Case 2: Label cell followed by non-empty value cell within next 2 columns
      const norm = normalizeHeaderText(text);
      for (const [key, set] of Object.entries(labelGroups)) {
        if (set.has(norm) && !result[key]) {
          for (let k = c + 1; k <= Math.min(c + 3, cells.length - 1); k += 1) {
            const nextVal = unwrapRawCell(cells[k]);
            if (nextVal !== null && nextVal !== undefined && String(nextVal).trim() !== '') {
              result[key] = nextVal instanceof Date ? nextVal : typeof nextVal === 'number' ? nextVal : String(nextVal).trim();
              result.foundLabels[key] = text;
              break;
            }
          }
        }
      }
    }
  }

  return result;
}

/**
 * Detects table header row(s), evaluates saved template if provided, and builds column map.
 */
function detectHeaderAndMapping(
  rows,
  {
    synonyms = [],
    minHeaderScore = 3,
    headerBlockLabels = {},
    template = null,
    fileVendorId = null,
    defaultDate = null,
    explicitMapping = null,
  } = {}
) {
  const synonymMap = buildSynonymMap(synonyms);
  const scanLimit = Math.min(MAX_HEADER_SCAN_ROWS, rows.length);

  let best = {
    headerRowIdx: 0,
    headerEndRowIdx: 0,
    score: -1,
    mapping: {},
    headerByField: {},
    mappedFieldsPerCol: new Map(),
    suggestionsByCol: new Map(),
    headerTexts: [],
  };

  for (let i = 0; i < scanLimit; i += 1) {
    const rowCells = rows[i]?.cells || [];
    const texts1 = rowCells.map(cellText);
    const single = scoreHeaderCandidate(texts1, synonymMap);
    if (single.score > best.score) {
      best = {
        ...single,
        headerRowIdx: i,
        headerEndRowIdx: i,
        headerTexts: texts1,
      };
    }

    // Try 2-line stacked header if next row exists, has no numbers/dates, and gains header evidence
    const nextCells = i + 1 < scanLimit ? rows[i + 1]?.cells || [] : [];
    const nextHasNumbers = nextCells.some((c) => typeof unwrapRawCell(c) === 'number');
    if (i + 1 < scanLimit && !nextHasNumbers && !looksLikeDataRow(nextCells)) {
      const maxLen = Math.max(texts1.length, nextCells.length);
      const mergedTexts = [];
      let hasParentheticalOrContinuation = false;
      for (let c = 0; c < maxLen; c += 1) {
        const a = texts1[c] || '';
        const b = cellText(nextCells[c]);
        if (/^\([^)]+\)$|^per\s+/i.test(b)) {
          hasParentheticalOrContinuation = true;
        }
        mergedTexts.push([a, b].filter(Boolean).join(' ').trim());
      }
      const stacked = scoreHeaderCandidate(mergedTexts, synonymMap, texts1);
      if (stacked.score > best.score || (stacked.score === best.score && hasParentheticalOrContinuation && stacked.score >= minHeaderScore)) {
        best = {
          ...stacked,
          headerRowIdx: i,
          headerEndRowIdx: i + 1,
          headerTexts: mergedTexts,
        };
      }
    }
  }

  let templateMismatch = false;
  let usedTemplate = null;
  let activeMapping = { ...best.mapping };
  let activeHeaderRowIdx = best.headerRowIdx;
  let activeHeaderEndRowIdx = best.headerEndRowIdx;

  // Apply explicit mapping override (from user mapping screen) if supplied
  if (explicitMapping && typeof explicitMapping === 'object') {
    if (Number.isInteger(explicitMapping.headerRowIndex) && explicitMapping.headerRowIndex >= 0 && explicitMapping.headerRowIndex < rows.length) {
      activeHeaderRowIdx = explicitMapping.headerRowIndex;
      activeHeaderEndRowIdx = Math.max(
        activeHeaderRowIdx,
        Number.isInteger(explicitMapping.headerEndRowIndex) ? explicitMapping.headerEndRowIndex : activeHeaderRowIdx
      );
    }
    const headerRowCells = rows[activeHeaderRowIdx]?.cells || [];
    const headerTextsAtRow = [];
    for (let c = 0; c < headerRowCells.length; c += 1) {
      if (activeHeaderEndRowIdx > activeHeaderRowIdx && rows[activeHeaderEndRowIdx]) {
        headerTextsAtRow[c] = [cellText(headerRowCells[c]), cellText(rows[activeHeaderEndRowIdx].cells[c])]
          .filter(Boolean)
          .join(' ')
          .trim();
      } else {
        headerTextsAtRow[c] = cellText(headerRowCells[c]);
      }
    }
    activeMapping = {};
    for (const [fieldKey, colSpec] of Object.entries(explicitMapping.columnMapping || {})) {
      if (colSpec === null || colSpec === undefined || colSpec === '') continue;
      if (Number.isInteger(colSpec) && colSpec >= 0) {
        activeMapping[fieldKey] = colSpec;
      } else if (typeof colSpec === 'string') {
        const normSpec = normalizeHeaderText(colSpec);
        const foundIdx = headerTextsAtRow.findIndex((h) => normalizeHeaderText(h) === normSpec);
        if (foundIdx >= 0) {
          activeMapping[fieldKey] = foundIdx;
        }
      }
    }
    best.headerTexts = headerTextsAtRow;
  } else if (template && template.columnMap && typeof template.columnMap === 'object') {
    // Try saved mapping template
    const targetIdx = Math.max(0, Math.min(rows.length - 1, (template.headerRow || 1) - 1));
    const targetCells = rows[targetIdx]?.cells || [];
    const targetTexts = targetCells.map(cellText);
    const tplMapping = {};
    let matchedCols = 0;
    let expectedCols = 0;
    for (const [fieldKey, colName] of Object.entries(template.columnMap)) {
      if (!colName) continue;
      expectedCols += 1;
      const normCol = normalizeHeaderText(colName);
      const idx = targetTexts.findIndex((h) => normalizeHeaderText(h) === normCol);
      if (idx >= 0) {
        tplMapping[fieldKey] = idx;
        matchedCols += 1;
      }
    }
    // Template matches if required key columns matched and at least half expected headers match
    if (expectedCols > 0 && matchedCols >= Math.ceil(expectedCols * 0.6) && tplMapping.productName !== undefined) {
      activeMapping = tplMapping;
      activeHeaderRowIdx = targetIdx;
      activeHeaderEndRowIdx = targetIdx;
      best.headerTexts = targetTexts;
      usedTemplate = template;
    } else {
      templateMismatch = true;
    }
  }

  // Recompute per-column info cleanly for preview & UI
  const colToField = new Map();
  for (const [fieldKey, colIdx] of Object.entries(activeMapping)) {
    if (Number.isInteger(colIdx) && colIdx >= 0) {
      colToField.set(colIdx, fieldKey);
    }
  }

  const headerTexts = best.headerTexts || [];
  const dataStartIdx = activeHeaderEndRowIdx + 1;
  const maxCols = Math.max(
    headerTexts.length,
    ...rows.slice(dataStartIdx, dataStartIdx + 5).map((r) => (r.cells ? r.cells.length : 0)),
    0
  );

  const detectedColumns = [];
  for (let c = 0; c < maxCols; c += 1) {
    const hText = headerTexts[c] || '';
    const { suggestions } = hText ? matchHeaderCell(hText, synonymMap) : { suggestions: [] };
    const samples = [];
    for (let r = dataStartIdx; r < Math.min(rows.length, dataStartIdx + 5); r += 1) {
      const val = unwrapRawCell(rows[r]?.cells?.[c]);
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        samples.push(val instanceof Date ? val.toISOString().slice(0, 10) : String(val).trim());
      }
      if (samples.length >= 3) break;
    }
    detectedColumns.push({
      colIndex: c,
      letter: columnIndexToLetter(c),
      headerText: hText || `Column ${columnIndexToLetter(c)}`,
      mappedTo: colToField.get(c) || null,
      suggestions,
      sampleValues: samples,
    });
  }

  const headerBlock = extractHeaderBlock(rows, activeHeaderRowIdx, headerBlockLabels);

  const hasVendorSource = Boolean(
    fileVendorId
    || activeMapping.vendorName !== undefined
    || headerBlock.vendorName
    || usedTemplate?.vendorId
    || explicitMapping?.defaultVendorId
  );
  const hasDateSource = Boolean(
    activeMapping.date !== undefined
    || headerBlock.dateRaw
    || explicitMapping?.defaultDate
    || defaultDate
  );
  const hasProduct = activeMapping.productName !== undefined;
  const hasQtyOrWeight = activeMapping.quantity !== undefined || activeMapping.weight !== undefined;
  const hasRateOrAmount = activeMapping.rate !== undefined || activeMapping.amount !== undefined;

  const missingFields = [];
  if (!hasVendorSource) missingFields.push('vendorName');
  if (!hasDateSource) missingFields.push('date');
  if (!hasProduct) missingFields.push('productName');
  if (!hasQtyOrWeight) missingFields.push('quantity_or_weight');
  if (!hasRateOrAmount) missingFields.push('rate_or_amount');

  const effectiveScore = explicitMapping ? Object.keys(activeMapping).length : best.score;
  const needsMapping = !explicitMapping && (
    rows.length === 0
    || effectiveScore < minHeaderScore
    || missingFields.length > 0
  );

  const inferredRateUnit = activeMapping.rate !== undefined
    ? inferRateUnitFromHeader(headerTexts[activeMapping.rate])
    : null;

  return {
    headerRowIndex: activeHeaderRowIdx,
    headerEndRowIndex: activeHeaderEndRowIdx,
    dataStartRowIndex: dataStartIdx,
    headerScore: effectiveScore,
    needsMapping,
    missingFields,
    templateMismatch,
    usedTemplateId: usedTemplate?.id || null,
    columnMapping: activeMapping,
    detectedColumns,
    headerBlock,
    inferredRateUnit,
  };
}

module.exports = {
  MAX_HEADER_SCAN_ROWS,
  columnIndexToLetter,
  buildSynonymMap,
  diceSimilarity,
  extractHeaderBlock,
  detectHeaderAndMapping,
  inferRateUnitFromHeader,
};
