const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { execFile } = require('child_process');
const env = require('../../configs/env');
const { AppError } = require('../../utils/errors');

const DISALLOWED_ARCHIVE_PATTERNS = [
  /vbaproject\.bin$/i,
  /\.exe$/i,
  /\.dll$/i,
  /\.bat$/i,
  /\.cmd$/i,
  /\.ps1$/i,
  /\.vbs$/i,
  /\.msi$/i,
];

let cachedSofficePath;

function findLibreOfficeBinary() {
  if (cachedSofficePath !== undefined) return cachedSofficePath;

  if (env.LIBREOFFICE_PATH && fsSync.existsSync(env.LIBREOFFICE_PATH)) {
    cachedSofficePath = env.LIBREOFFICE_PATH;
    return cachedSofficePath;
  }

  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
        'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
      ]
    : ['/usr/bin/soffice', '/usr/local/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'];

  for (const c of candidates) {
    if (fsSync.existsSync(c)) {
      cachedSofficePath = c;
      return cachedSofficePath;
    }
  }

  // Check PATH directories
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const binName = process.platform === 'win32' ? 'soffice.exe' : 'soffice';
  for (const dir of pathDirs) {
    const full = path.join(dir, binName);
    if (fsSync.existsSync(full)) {
      cachedSofficePath = full;
      return cachedSofficePath;
    }
  }

  cachedSofficePath = null;
  return null;
}

function isXlsSupported() {
  return Boolean(findLibreOfficeBinary());
}

/**
 * Pure Buffer ZIP Central Directory parser (no external dependencies).
 * Inspects entry names, compressed sizes, and uncompressed sizes BEFORE inflating entries.
 */
function parseZipCentralDirectory(buffer, { maxUncompressedBytes, maxCompressionRatio = 100 }) {
  // Locate End of Central Directory (PK\x05\x06) scanning backwards from end of buffer
  const minEocdOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocdOffset; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new AppError('VALIDATION_ERROR', 'Corrupted or invalid .xlsx ZIP archive', [
      { field: 'file', message: 'Invalid .xlsx archive structure' },
    ]);
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > buffer.length) {
    throw new AppError('VALIDATION_ERROR', 'Truncated or corrupted .xlsx ZIP central directory');
  }

  const entries = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new AppError('VALIDATION_ERROR', 'Invalid ZIP central directory entry in .xlsx');
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const fileName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (DISALLOWED_ARCHIVE_PATTERNS.some((re) => re.test(fileName))) {
      throw new AppError(
        'MACRO_FILE_REJECTED',
        `Rejected "${fileName}": macro-enabled workbooks and embedded executables are not allowed`
      );
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxUncompressedBytes) {
      throw new AppError(
        'ZIP_BOMB_DETECTED',
        `Uncompressed workbook size exceeds maximum allowed limit (${Math.round(maxUncompressedBytes / (1024 * 1024))} MB)`
      );
    }

    if (compressedSize > 1024 && uncompressedSize / compressedSize > maxCompressionRatio) {
      throw new AppError(
        'ZIP_BOMB_DETECTED',
        `Suspicious compression ratio detected in archive entry "${fileName}"`
      );
    }

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  return { entries, totalUncompressed };
}

function readZipEntryBuffer(zipBuffer, entry, maxEntryBytes = 50 * 1024 * 1024) {
  if (!entry) return null;
  if (entry.uncompressedSize > maxEntryBytes) {
    throw new AppError('ZIP_BOMB_DETECTED', `Archive entry "${entry.fileName}" exceeds safe read limit`);
  }
  const lh = entry.localHeaderOffset;
  if (lh + 30 > zipBuffer.length || zipBuffer.readUInt32LE(lh) !== 0x04034b50) {
    throw new AppError('VALIDATION_ERROR', `Invalid ZIP local header for "${entry.fileName}"`);
  }
  const nameLen = zipBuffer.readUInt16LE(lh + 26);
  const extraLen = zipBuffer.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const compressedSlice = zipBuffer.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return compressedSlice;
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(compressedSlice, { maxOutputLength: maxEntryBytes });
  }
  throw new AppError('VALIDATION_ERROR', `Unsupported ZIP compression method (${entry.compressionMethod}) in .xlsx`);
}

function inspectUploadedSpreadsheet(buffer, originalName, settings = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Uploaded file is empty', [{ field: 'file', message: 'Empty file' }]);
  }

  const maxFileMb = Number(settings.maxFileMb || 20);
  if (buffer.length > maxFileMb * 1024 * 1024) {
    throw new AppError('PAYLOAD_TOO_LARGE', `File "${originalName}" exceeds maximum size of ${maxFileMb} MB`);
  }

  const ext = path.extname(String(originalName || '')).replace('.', '').toLowerCase();
  if (ext === 'xlsm' || ext === 'xlsb') {
    throw new AppError(
      'MACRO_FILE_REJECTED',
      `Macro/binary Excel format .${ext} is not allowed. Please save as .xlsx without macros.`
    );
  }

  const isZipSig = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  const isOleSig =
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1;

  if (ext === 'xlsx') {
    if (!isZipSig) {
      throw new AppError('VALIDATION_ERROR', `File "${originalName}" does not have a valid .xlsx signature`, [
        { field: 'file', message: 'Invalid .xlsx magic bytes' },
      ]);
    }
    const maxUncompressedMb = Number(settings.maxUncompressedMb || 200);
    const maxCompressionRatio = Number(settings.maxCompressionRatio || 100);
    const archiveInfo = parseZipCentralDirectory(buffer, {
      maxUncompressedBytes: maxUncompressedMb * 1024 * 1024,
      maxCompressionRatio,
    });
    const hasWorkbook = archiveInfo.entries.some((e) => e.fileName.toLowerCase() === 'xl/workbook.xml');
    if (!hasWorkbook) {
      throw new AppError('VALIDATION_ERROR', `"${originalName}" is a ZIP file but not a valid Excel .xlsx workbook`);
    }
    return {
      format: 'XLSX',
      ext: 'xlsx',
      mimeDetected: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      archiveInfo,
    };
  }

  if (ext === 'xls') {
    if (!isOleSig) {
      throw new AppError('VALIDATION_ERROR', `File "${originalName}" does not have a valid .xls signature`);
    }
    if (!isXlsSupported()) {
      throw new AppError(
        'XLS_UNSUPPORTED',
        'Please save the file as .xlsx and upload again'
      );
    }
    return {
      format: 'XLS',
      ext: 'xls',
      mimeDetected: 'application/vnd.ms-excel',
    };
  }

  if (ext === 'csv') {
    if (buffer.includes(0x00) || isZipSig || isOleSig) {
      throw new AppError('VALIDATION_ERROR', `File "${originalName}" is binary and not a valid CSV file`);
    }
    return {
      format: 'CSV',
      ext: 'csv',
      mimeDetected: 'text/csv',
    };
  }

  throw new AppError(
    'VALIDATION_ERROR',
    `Unsupported file extension ".${ext || 'unknown'}". Allowed formats: .xlsx, .csv${isXlsSupported() ? ', .xls' : ''}`
  );
}

/**
 * Converts a legacy .xls Buffer to .xlsx using LibreOffice headless in an isolated temp folder.
 */
async function convertXlsBufferToXlsx(xlsBuffer, { sofficePath = null, timeoutMs = 30000 } = {}) {
  const bin = sofficePath || findLibreOfficeBinary();
  if (!bin) {
    throw new AppError('XLS_UNSUPPORTED', 'Please save the file as .xlsx and upload again');
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'millerp-xls-'));
  const inPath = path.join(workDir, `${crypto.randomUUID()}.xls`);
  const outPath = inPath.replace(/\.xls$/i, '.xlsx');

  try {
    await fs.writeFile(inPath, xlsBuffer);
    await new Promise((resolve, reject) => {
      execFile(
        bin,
        [
          '--headless',
          '--norestore',
          '--nodefault',
          '--nolockcheck',
          '--nofirststartwizard',
          '--convert-to',
          'xlsx',
          '--outdir',
          workDir,
          inPath,
        ],
        { timeout: timeoutMs },
        (err) => {
          if (err) {
            return reject(new AppError('XLS_UNSUPPORTED', `LibreOffice .xls conversion failed: ${err.message}`));
          }
          return resolve();
        }
      );
    });

    const converted = await fs.readFile(outPath);
    return converted;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = {
  isXlsSupported,
  findLibreOfficeBinary,
  parseZipCentralDirectory,
  readZipEntryBuffer,
  inspectUploadedSpreadsheet,
  convertXlsBufferToXlsx,
};

