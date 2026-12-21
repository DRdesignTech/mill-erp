/**
 * Zero-dependency client-side spreadsheet preview parser for .xlsx and .csv files.
 * Uses native DecompressionStream('deflate-raw') and DOMParser to show an instant
 * summary (sheets, headers, row count, sample rows) before uploading to the server.
 */

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function readZipEntries(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8');

  // Find End of Central Directory (PK\x05\x06)
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid .xlsx archive.');

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cursor = view.getUint32(eocdOffset + 16, true);
  const entries = new Map();

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    entries.set(name, { method, compressedSize, localHeaderOffset });
  }

  return {
    entries,
    async readText(entryName) {
      const entry = entries.get(entryName);
      if (!entry) return null;
      const lh = entry.localHeaderOffset;
      const lhNameLen = view.getUint16(lh + 26, true);
      const lhExtraLen = view.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lhNameLen + lhExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + entry.compressedSize);
      const out = entry.method === 8 ? await inflateRaw(raw) : raw;
      return decoder.decode(out);
    },
  };
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/[0-9]/g, '');
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

async function parseCsvFile(file) {
  const text = await file.text();
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      fileName: file.name,
      sizeBytes: file.size,
      format: 'CSV',
      sheetNames: ['Sheet1'],
      headers: [],
      totalDataRows: 0,
      sampleRows: [],
    };
  }
  const headers = parseCsvLine(lines[0]);
  const dataLines = lines.slice(1);
  return {
    fileName: file.name,
    sizeBytes: file.size,
    format: 'CSV',
    sheetNames: ['Sheet1'],
    headers,
    totalDataRows: dataLines.length,
    sampleRows: dataLines.map(parseCsvLine),
  };
}

async function parseXlsxFile(file) {
  const buffer = await file.arrayBuffer();
  const zip = readZipEntries(buffer);
  const parser = new DOMParser();

  // Sheet names
  const wbXml = await zip.readText('xl/workbook.xml');
  const sheetNames = [];
  if (wbXml) {
    const wbDoc = parser.parseFromString(wbXml, 'application/xml');
    wbDoc.querySelectorAll('sheet').forEach((s) => {
      const n = s.getAttribute('name');
      if (n) sheetNames.push(n);
    });
  }

  // Shared strings
  const sharedStrings = [];
  const ssXml = await zip.readText('xl/sharedStrings.xml');
  if (ssXml) {
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    ssDoc.querySelectorAll('si').forEach((si) => {
      const textParts = Array.from(si.querySelectorAll('t')).map((t) => t.textContent || '');
      sharedStrings.push(textParts.join(''));
    });
  }

  // First worksheet
  const sheetXml = (await zip.readText('xl/worksheets/sheet1.xml')) || null;
  if (!sheetXml) {
    return {
      fileName: file.name,
      sizeBytes: file.size,
      format: 'XLSX',
      sheetNames,
      headers: [],
      totalDataRows: 0,
      sampleRows: [],
    };
  }

  const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');
  const allRows = [];
  sheetDoc.querySelectorAll('sheetData > row').forEach((rowEl) => {
    const cells = [];
    rowEl.querySelectorAll('c').forEach((c) => {
      const ci = colRefToIndex(c.getAttribute('r'));
      const type = c.getAttribute('t');
      let val;
      if (type === 's') {
        const vEl = c.querySelector('v');
        const idx = vEl ? Number(vEl.textContent) : -1;
        val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (type === 'inlineStr') {
        val = Array.from(c.querySelectorAll('t')).map((t) => t.textContent || '').join('');
      } else if (type === 'b') {
        val = c.querySelector('v')?.textContent === '1' ? 'TRUE' : 'FALSE';
      } else {
        val = c.querySelector('v')?.textContent || '';
      }
      cells[ci] = String(val).trim();
    });
    if (cells.some((x) => x && x.length > 0)) {
      allRows.push(cells);
    }
  });

  if (allRows.length === 0) {
    return {
      fileName: file.name,
      sizeBytes: file.size,
      format: 'XLSX',
      sheetNames: sheetNames.length ? sheetNames : ['Sheet1'],
      headers: [],
      totalDataRows: 0,
      sampleRows: [],
    };
  }

  // Pick the first row with at least 2 non-empty cells as the header row
  let headerIdx = 0;
  for (let i = 0; i < Math.min(allRows.length, 10); i += 1) {
    const nonEmpty = allRows[i].filter((v) => v && v.length > 0).length;
    if (nonEmpty >= 2) {
      headerIdx = i;
      break;
    }
  }

  const rawHeaders = allRows[headerIdx] || [];
  const dataRows = allRows.slice(headerIdx + 1);
  const colCount = Math.max(
    rawHeaders.length,
    ...dataRows.map((r) => r.length)
  );
  const headers = Array.from({ length: colCount }, (_, i) => rawHeaders[i] || `Column ${i + 1}`);

  return {
    fileName: file.name,
    sizeBytes: file.size,
    format: 'XLSX',
    sheetNames: sheetNames.length ? sheetNames : ['Sheet1'],
    headers,
    totalDataRows: dataRows.length,
    sampleRows: dataRows.map((r) =>
      Array.from({ length: colCount }, (_, i) => r[i] || '')
    ),
  };
}

export async function parseSpreadsheetPreview(file) {
  const lower = String(file?.name || '').toLowerCase();
  if (lower.endsWith('.csv')) return parseCsvFile(file);
  if (lower.endsWith('.xlsx')) return parseXlsxFile(file);
  return {
    fileName: file.name,
    sizeBytes: file.size,
    format: lower.endsWith('.xls') ? 'XLS' : 'FILE',
    sheetNames: [],
    headers: [],
    totalDataRows: null,
    sampleRows: [],
    note: 'Preview is available for .xlsx and .csv files. Click Upload to process this file on the server.',
  };
}
