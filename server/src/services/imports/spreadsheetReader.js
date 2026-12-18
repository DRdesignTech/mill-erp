const stream = require('stream');
const ExcelJS = require('exceljs');
const { parse: parseCsv } = require('csv-parse');
const { AppError } = require('../../utils/errors');
const { parseZipCentralDirectory, readZipEntryBuffer } = require('./spreadsheetSafety');

const BUILTIN_DATE_NUMFMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCodePoint(Number.parseInt(h, 16)));
}

function parseAttr(attrText, name) {
  const re = new RegExp(`(?:^|\\s)${name}="([^"]*)"`);
  const m = String(attrText || '').match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

/**
 * Extracts workbook metadata (`date1904`, sheet list, sharedStrings, date style IDs)
 * cleanly from the verified ZIP archive before streaming worksheet XMLs.
 */
function extractXlsxArchiveMetadata(xlsxBuffer, { maxSheets = 10, maxUncompressedMb = 200, maxCompressionRatio = 100 } = {}) {
  const { entries } = parseZipCentralDirectory(xlsxBuffer, {
    maxUncompressedBytes: maxUncompressedMb * 1024 * 1024,
    maxCompressionRatio,
  });

  const entryMap = new Map(entries.map((e) => [e.fileName, e]));

  // 1. Parse xl/workbook.xml
  const wbEntry = entryMap.get('xl/workbook.xml');
  const wbXml = wbEntry ? readZipEntryBuffer(xlsxBuffer, wbEntry).toString('utf8') : '';
  const date1904 = /<workbookPr[^>]*\bdate1904="(?:1|true)"/i.test(wbXml);

  const sheets = [];
  const sheetRe = /<sheet\s+([^>]+?)\/?>/g;
  let sm;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    const attrs = sm[1];
    sheets.push({
      name: parseAttr(attrs, 'name') || `Sheet${sheets.length + 1}`,
      sheetId: Number(parseAttr(attrs, 'sheetId') || sheets.length + 1),
      rId: parseAttr(attrs, 'r:id') || '',
      state: parseAttr(attrs, 'state') || 'visible',
    });
  }

  if (sheets.length > maxSheets) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Workbook contains ${sheets.length} sheets, exceeding maximum allowed limit of ${maxSheets}`,
      [{ field: 'file', message: `Max ${maxSheets} sheets allowed` }]
    );
  }

  // 2. Parse xl/_rels/workbook.xml.rels
  const relsEntry = entryMap.get('xl/_rels/workbook.xml.rels');
  const relsXml = relsEntry ? readZipEntryBuffer(xlsxBuffer, relsEntry).toString('utf8') : '';
  const workbookRels = [];
  const relRe = /<Relationship\s+([^>]+?)\/?>/g;
  let rm;
  while ((rm = relRe.exec(relsXml)) !== null) {
    const attrs = rm[1];
    workbookRels.push({
      Id: parseAttr(attrs, 'Id'),
      Target: parseAttr(attrs, 'Target'),
      Type: parseAttr(attrs, 'Type'),
    });
  }

  // 3. Parse xl/sharedStrings.xml cleanly (ExcelJS WorkbookReader has ordering quirks on single-pass streams)
  const sharedStrings = [];
  const ssEntry = entryMap.get('xl/sharedStrings.xml');
  if (ssEntry) {
    const ssXml = readZipEntryBuffer(xlsxBuffer, ssEntry).toString('utf8');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let sim;
    while ((sim = siRe.exec(ssXml)) !== null) {
      const inner = sim[1];
      const parts = [];
      const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRe.exec(inner)) !== null) {
        parts.push(decodeXmlEntities(tm[1]));
      }
      sharedStrings.push(parts.join(''));
    }
  }

  // 4. Parse xl/styles.xml for date numFmt detection (xf index -> isDateStyle)
  const dateStyleIndexes = new Set();
  const stylesEntry = entryMap.get('xl/styles.xml');
  if (stylesEntry) {
    const stylesXml = readZipEntryBuffer(xlsxBuffer, stylesEntry).toString('utf8');
    const customDateFmts = new Set();
    const numFmtRe = /<numFmt\s+([^>]+?)\/?>/g;
    let nfm;
    while ((nfm = numFmtRe.exec(stylesXml)) !== null) {
      const id = Number(parseAttr(nfm[1], 'numFmtId'));
      const code = String(parseAttr(nfm[1], 'formatCode') || '').toLowerCase();
      if (/[dy]/.test(code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''))) {
        customDateFmts.add(id);
      }
    }

    const cellXfsMatch = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
    if (cellXfsMatch) {
      const xfRe = /<xf\s+([^>]+?)(?:\/>|>[\s\S]*?<\/xf>)/g;
      let xfm;
      let xfIdx = 0;
      while ((xfm = xfRe.exec(cellXfsMatch[1])) !== null) {
        const fmtId = Number(parseAttr(xfm[1], 'numFmtId'));
        if (BUILTIN_DATE_NUMFMT_IDS.has(fmtId) || customDateFmts.has(fmtId)) {
          dateStyleIndexes.add(xfIdx);
        }
        xfIdx += 1;
      }
    }
  }

  // 5. Extract merged cell coordinates & hidden row numbers per sheet XML
  const mergesBySheetKey = new Map();
  const hiddenRowsBySheetKey = new Map();
  for (const rel of workbookRels) {
    if (!rel.Target || !rel.Target.includes('worksheets/')) continue;
    const cleanRel = rel.Target.replace(/^\/?xl\//i, '').replace(/^\//, '');
    const wsEntry = entryMap.get(`xl/${cleanRel}`);
    if (!wsEntry) continue;
    if (wsEntry.uncompressedSize <= 30 * 1024 * 1024) {
      const wsXml = readZipEntryBuffer(xlsxBuffer, wsEntry).toString('utf8');
      const mergeBlock = wsXml.match(/<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/);
      if (mergeBlock) {
        const ranges = [];
        const mcRe = /<mergeCell\s+ref="([^"]+)"/g;
        let mcm;
        while ((mcm = mcRe.exec(mergeBlock[1])) !== null) {
          ranges.push(parseCellRangeRef(mcm[1]));
        }
        mergesBySheetKey.set(cleanRel, ranges.filter(Boolean));
      }
      const hiddenRows = new Set();
      const hiddenRowRe = /<row\b([^>]*\bhidden="(?:1|true)"[^>]*)>/gi;
      let hrm;
      while ((hrm = hiddenRowRe.exec(wsXml)) !== null) {
        const rNum = Number(parseAttr(hrm[1], 'r'));
        if (rNum > 0) hiddenRows.add(rNum);
      }
      if (hiddenRows.size > 0) {
        hiddenRowsBySheetKey.set(cleanRel, hiddenRows);
      }
    }
  }

  return {
    date1904,
    sheets,
    workbookRels,
    sharedStrings,
    dateStyleIndexes,
    mergesBySheetKey,
    hiddenRowsBySheetKey,
  };
}

function colLettersToIndex(letters) {
  let num = 0;
  for (let i = 0; i < letters.length; i += 1) {
    num = num * 26 + (letters.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellRangeRef(refStr) {
  const m = String(refStr || '').match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return {
    sc: colLettersToIndex(m[1].toUpperCase()),
    sr: Number(m[2]),
    ec: colLettersToIndex(m[3].toUpperCase()),
    er: Number(m[4]),
  };
}

function excelSerialToIsoDate(serial, date1904 = false) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial <= 0) return null;
  // 1904 epoch starts 1904-01-01; 1900 epoch starts 1899-12-30 (accounts for Excel's fake 1900 leap day at serial 60)
  let days = Math.floor(serial);
  if (!date1904 && days < 60) {
    days += 1;
  }
  const baseMs = date1904
    ? Date.UTC(1904, 0, 1)
    : Date.UTC(1899, 11, 30);
  const d = new Date(baseMs + days * 86400000);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  if (y < 1900 || y > 2100) return null;
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function extractStreamCellValue(rawVal, { sharedStrings = [], date1904 = false, isDateStyle = false } = {}) {
  if (rawVal === null || rawVal === undefined) {
    return { rawValue: null, displayText: '', formulaNoValue: false, isFormula: false };
  }

  if (rawVal instanceof Date) {
    const iso = rawVal.toISOString().slice(0, 10);
    return { rawValue: iso, displayText: iso, formulaNoValue: false, isFormula: false, isExcelDate: true };
  }

  if (typeof rawVal === 'object') {
    if (rawVal.sharedString !== undefined && rawVal.sharedString !== null) {
      const txt = sharedStrings[rawVal.sharedString] ?? '';
      return { rawValue: txt, displayText: String(txt).trim(), formulaNoValue: false, isFormula: false };
    }
    if (rawVal.formula !== undefined || rawVal.sharedFormula !== undefined) {
      const res = rawVal.result;
      if (res === undefined || res === null) {
        return { rawValue: null, displayText: '', formulaNoValue: true, isFormula: true, formulaText: rawVal.formula || null };
      }
      if (typeof res === 'object' && res.error) {
        return { rawValue: null, displayText: String(res.error), formulaNoValue: true, isFormula: true };
      }
      if (res instanceof Date) {
        const iso = res.toISOString().slice(0, 10);
        return { rawValue: iso, displayText: iso, formulaNoValue: false, isFormula: true, isExcelDate: true };
      }
      if (typeof res === 'number' && isDateStyle) {
        const iso = excelSerialToIsoDate(res, date1904);
        if (iso) return { rawValue: iso, displayText: iso, formulaNoValue: false, isFormula: true, isExcelDate: true };
      }
      return { rawValue: res, displayText: String(res).trim(), formulaNoValue: false, isFormula: true };
    }
    if (Array.isArray(rawVal.richText)) {
      const joined = rawVal.richText.map((r) => r.text || '').join('');
      return { rawValue: joined, displayText: joined.trim(), formulaNoValue: false, isFormula: false };
    }
    if (rawVal.text !== undefined) {
      return { rawValue: rawVal.text, displayText: String(rawVal.text).trim(), formulaNoValue: false, isFormula: false };
    }
    if (rawVal.error !== undefined) {
      return { rawValue: null, displayText: String(rawVal.error), formulaNoValue: true, isFormula: false };
    }
  }

  if (typeof rawVal === 'number') {
    if (isDateStyle) {
      const iso = excelSerialToIsoDate(rawVal, date1904);
      if (iso) {
        return { rawValue: iso, displayText: iso, formulaNoValue: false, isFormula: false, isExcelDate: true, fromSerial: rawVal };
      }
    }
    return { rawValue: rawVal, displayText: String(rawVal), formulaNoValue: false, isFormula: false };
  }

  // Keep leading '=' / '+' / '-' / '@' strictly as plain string (never evaluate formulas)
  const str = String(rawVal);
  return { rawValue: str, displayText: str.trim(), formulaNoValue: false, isFormula: false };
}

/**
 * Streams an .xlsx Buffer using exceljs.stream.xlsx.WorkbookReader with constant memory.
 */
async function readXlsxWorkbookStreaming(xlsxBuffer, settings = {}, onProgress = null) {
  const maxSheets = Number(settings.maxSheetsPerFile || 10);
  const maxRows = Number(settings.maxRowsPerFile || 5000);
  const maxCols = Number(settings.maxColumnsPerSheet || 60);

  const meta = extractXlsxArchiveMetadata(xlsxBuffer, {
    maxSheets,
    maxUncompressedMb: Number(settings.maxUncompressedMb || 200),
    maxCompressionRatio: Number(settings.maxCompressionRatio || 100),
  });

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(stream.Readable.from([xlsxBuffer]), {
    worksheets: 'emit',
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'cache',
    entries: 'ignore',
  });

  // Pre-seed model, rels & sharedStrings so WorkbookReader handles out-of-order ZIP entries cleanly
  reader.model = { sheets: meta.sheets };
  reader.workbookRels = meta.workbookRels;
  reader.sharedStrings = meta.sharedStrings;
  reader.properties = { date1904: meta.date1904 };

  const worksheets = [];
  let totalDataRowsSeen = 0;

  for await (const wsReader of reader) {
    // Resolve exact sheet info from meta.sheets & workbookRels
    const cleanRelKey = `worksheets/sheet${wsReader.id}.xml`;
    const matchedRel = meta.workbookRels.find(
      (r) => String(r.Target || '').replace(/^\/?xl\//i, '').replace(/^\//, '') === cleanRelKey
    );
    const matchedMeta = matchedRel
      ? meta.sheets.find((s) => s.rId === matchedRel.Id)
      : meta.sheets[worksheets.length];

    const sheetName = matchedMeta?.name || wsReader.name || `Sheet${worksheets.length + 1}`;
    const isSheetHidden = matchedMeta?.state === 'hidden' || matchedMeta?.state === 'veryHidden';
    const mergeRanges = meta.mergesBySheetKey.get(cleanRelKey) || [];
    const hiddenRowSet = meta.hiddenRowsBySheetKey.get(cleanRelKey) || new Set();

    const rows = [];
    const mergeValues = new Map(); // key `${sr}:${sc}` -> top-left extracted cell
    let maxColSeen = 0;

    for await (const row of wsReader) {
      totalDataRowsSeen += 1;
      if (totalDataRowsSeen > maxRows) {
        throw new AppError(
          'VALIDATION_ERROR',
          `File exceeds maximum allowed rows (${maxRows})`,
          [{ field: 'file', message: `Max ${maxRows} rows supported per file` }]
        );
      }

      const rawValues = row.values || [];
      const rowLimitCol = Math.min(maxCols, Math.max(0, rawValues.length - 1));
      if (rawValues.length - 1 > maxCols) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Sheet "${sheetName}" row ${row.number} exceeds maximum allowed columns (${maxCols})`,
          [{ field: 'file', message: `Max ${maxCols} columns allowed` }]
        );
      }
      if (rowLimitCol > maxColSeen) maxColSeen = rowLimitCol;

      const cells = [];
      for (let c = 1; c <= rowLimitCol; c += 1) {
        const cellObj = row.getCell(c);
        const styleIdx = cellObj?._styleId ?? cellObj?.style?.numFmt ? null : null;
        // Detect Excel date style via ExcelJS style numFmt OR styleId lookup
        const cellNumFmt = String(cellObj?.numFmt || '');
        const hasExcelJsDateFmt =
          cellNumFmt && /[dy]/i.test(cellNumFmt.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''));
        const isDateStyle = Boolean(
          hasExcelJsDateFmt || (typeof styleIdx === 'number' && meta.dateStyleIndexes.has(styleIdx))
        );

        let extracted = extractStreamCellValue(rawValues[c], {
          sharedStrings: meta.sharedStrings,
          date1904: meta.date1904,
          isDateStyle,
        });

        // Apply merged top-left propagation
        for (const mr of mergeRanges) {
          if (row.number >= mr.sr && row.number <= mr.er && c >= mr.sc && c <= mr.ec) {
            const topKey = `${mr.sr}:${mr.sc}`;
            if (row.number === mr.sr && c === mr.sc) {
              mergeValues.set(topKey, extracted);
            } else if ((!extracted.displayText || extracted.displayText === '') && mergeValues.has(topKey)) {
              extracted = { ...mergeValues.get(topKey), fromMergedCell: true };
            }
            break;
          }
        }

        cells[c - 1] = extracted;
      }

      // Check if any trailing columns belong to horizontal merges beyond rawValues.length - 1
      for (const mr of mergeRanges) {
        if (row.number >= mr.sr && row.number <= mr.er && mr.ec <= maxCols) {
          for (let c = Math.max(mr.sc, rowLimitCol + 1); c <= mr.ec; c += 1) {
            const topKey = `${mr.sr}:${mr.sc}`;
            if (mergeValues.has(topKey)) {
              cells[c - 1] = { ...mergeValues.get(topKey), fromMergedCell: true };
              if (c > maxColSeen) maxColSeen = c;
            }
          }
        }
      }

      rows.push({
        rowNumber: row.number,
        isHidden: Boolean(row.hidden || isSheetHidden || hiddenRowSet.has(row.number)),
        cells,
      });

      if (typeof onProgress === 'function' && totalDataRowsSeen % 250 === 0) {
        await onProgress(totalDataRowsSeen);
      }
    }

    worksheets.push({
      sheetName,
      isHidden: isSheetHidden,
      colCount: maxColSeen,
      rows,
    });
  }

  return {
    format: 'XLSX',
    date1904: meta.date1904,
    sheetCount: worksheets.length,
    totalRows: totalDataRowsSeen,
    worksheets,
  };
}

/**
 * Decodes CSV buffer (UTF-8 BOM, UTF-8, or Windows-1252/Latin1 fallback) and parses streamingly.
 */
async function readCsvSpreadsheet(buffer, settings = {}) {
  const maxRows = Number(settings.maxRowsPerFile || 5000);
  const maxCols = Number(settings.maxColumnsPerSheet || 60);

  let text;
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    text = buffer.subarray(3).toString('utf8');
  } else {
    const utf8 = buffer.toString('utf8');
    text = utf8.includes('\uFFFD') ? buffer.toString('latin1') : utf8;
  }

  const rows = [];
  let maxColSeen = 0;

  const parser = stream.Readable.from([text]).pipe(
    parseCsv({
      bom: true,
      relax_column_count: true,
      skip_empty_lines: false,
      trim: false,
    })
  );

  let rowNum = 0;
  for await (const record of parser) {
    rowNum += 1;
    if (rowNum > maxRows) {
      throw new AppError('VALIDATION_ERROR', `CSV exceeds maximum allowed rows (${maxRows})`);
    }
    if (record.length > maxCols) {
      throw new AppError('VALIDATION_ERROR', `CSV row ${rowNum} exceeds maximum allowed columns (${maxCols})`);
    }
    if (record.length > maxColSeen) maxColSeen = record.length;

    rows.push({
      rowNumber: rowNum,
      isHidden: false,
      cells: record.map((val) => ({
        rawValue: val,
        displayText: String(val ?? '').trim(),
        formulaNoValue: false,
        isFormula: false,
      })),
    });
  }

  return {
    format: 'CSV',
    date1904: false,
    sheetCount: 1,
    totalRows: rowNum,
    worksheets: [
      {
        sheetName: 'CSV',
        isHidden: false,
        colCount: maxColSeen,
        rows,
      },
    ],
  };
}

module.exports = {
  readXlsxWorkbookStreaming,
  readCsvSpreadsheet,
  extractXlsxArchiveMetadata,
  excelSerialToIsoDate,
  colLettersToIndex,
};
