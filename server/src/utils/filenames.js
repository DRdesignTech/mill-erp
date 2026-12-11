const path = require('path');

const ALLOWED_TYPES = {
  jpg: { mime: 'image/jpeg', ext: 'jpg' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' },
  pdf: { mime: 'application/pdf', ext: 'pdf' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  xls: { mime: 'application/vnd.ms-excel', ext: 'xls' },
  csv: { mime: 'text/csv', ext: 'csv' },
};

function sanitizeOriginalName(name) {
  const base = path.basename(String(name || 'file'));
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200) || 'upload';
}

function detectFileSignature(buffer, originalName) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  const ext = path.extname(String(originalName || '')).replace('.', '').toLowerCase();

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mimeType: ALLOWED_TYPES.jpg.mime };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: ALLOWED_TYPES.png.mime };
  }
  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { ext: 'pdf', mimeType: ALLOWED_TYPES.pdf.mime };
  }
  // XLSX (OOXML ZIP): PK\x03\x04
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (ext === 'xlsx') {
      return { ext: 'xlsx', mimeType: ALLOWED_TYPES.xlsx.mime };
    }
    return null;
  }
  // XLS (OLE2 Compound Document): D0 CF 11 E0 A1 B1 1A E1
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  ) {
    if (ext === 'xls') {
      return { ext: 'xls', mimeType: ALLOWED_TYPES.xls.mime };
    }
    return null;
  }
  // CSV: must have .csv extension and contain valid printable text without NUL bytes
  if (ext === 'csv' && !buffer.includes(0x00)) {
    const sample = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8');
    if (!sample.includes('\uFFFD')) {
      return { ext: 'csv', mimeType: ALLOWED_TYPES.csv.mime };
    }
  }

  return null;
}

module.exports = {
  ALLOWED_TYPES,
  sanitizeOriginalName,
  detectFileSignature,
};
