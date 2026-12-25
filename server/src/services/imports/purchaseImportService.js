const ExcelJS = require('exceljs');
const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const env = require('../../configs/env');
const { AppError } = require('../../utils/errors');
const { IMPORT_FIELD_KEYS } = require('../../utils/importSynonyms');
const { formatMoney } = require('../../utils/money');
const { formatCalendarDate, parseCalendarDate } = require('../../utils/dates');
const { parsePagination } = require('../../utils/pagination');
const { sha256Hex } = require('../../utils/crypto');
const { sanitizeOriginalName } = require('../../utils/filenames');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const fileService = require('../file.service');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { enqueueJob, registerJobHandler, triggerInlineWorker } = require('../jobs/jobQueueService');
const { createPurchaseInTx, submitPurchaseInTx } = require('../purchases/purchaseService');
const { inspectUploadedSpreadsheet, isXlsSupported, convertXlsBufferToXlsx } = require('./spreadsheetSafety');
const { readXlsxWorkbookStreaming, readCsvSpreadsheet } = require('./spreadsheetReader');
const { detectHeaderAndMapping } = require('./headerMapper');
const { sanitizeFormulaCellText } = require('./valueNormalizer');
const { loadMatcherContext, normalizeEntityName, ensureProductForImportRow } = require('./importMatcher');
const {
  getImportSettings,
  loadHistoricalProductRates,
  validateStagedRowData,
  evaluateGroup,
} = require('./importValidator');
const { IMPORT_JOB_TYPE, syncBatchStatus } = require('./purchaseImportWorker');

const APPROVE_TX_OPTS = { maxWait: 15000, timeout: 60000 };
const BULK_APPROVE_JOB_TYPE = 'PURCHASE_IMPORT_BULK_APPROVE';

/**
 * Escapes leading spreadsheet formula characters on exported CSV/Excel cells.
 */
function sanitizeExportCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function serializeGroup(group) {
  return {
    id: group.id,
    fileId: group.fileId,
    sheetName: group.sheetName,
    groupKey: group.groupKey,
    vendorId: group.vendorId,
    vendor: group.vendor || null,
    vendorNameRaw: group.vendorNameRaw,
    purchaseDate: group.purchaseDate ? formatCalendarDate(group.purchaseDate) : null,
    billNumber: group.billNumber,
    billDate: group.billDate ? formatCalendarDate(group.billDate) : null,
    status: group.status,
    purchaseId: group.purchaseId,
    purchase: group.purchase || null,
    subtotal: formatMoney(group.subtotal),
    chargesAdd: formatMoney(group.chargesAdd),
    chargesDeduct: formatMoney(group.chargesDeduct),
    taxTotal: formatMoney(group.taxTotal),
    roundOff: formatMoney(group.roundOff),
    netPayable: formatMoney(group.netPayable),
    sheetNetAmount: group.sheetNetAmount !== null && group.sheetNetAmount !== undefined ? formatMoney(group.sheetNetAmount) : null,
    charges: group.charges || [],
    issues: group.issues || [],
    errorCount: group.errorCount,
    warningCount: group.warningCount,
    useCalculatedTotals: group.useCalculatedTotals,
    version: group.version,
    approvedBy: group.approvedBy || null,
    approvedAt: group.approvedAt,
    rejectedBy: group.rejectedBy || null,
    rejectedAt: group.rejectedAt,
    rejectReason: group.rejectReason,
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
    ...(group.file ? { file: group.file } : {}),
    ...(group.rows ? { rows: group.rows } : {}),
  };
}

async function getLimits() {
  const settings = await getImportSettings(prisma);
  const xlsSupported = isXlsSupported();
  return {
    maxFileMb: settings.import.maxFileMb,
    maxFilesPerUpload: settings.import.maxFilesPerUpload,
    maxSheetsPerFile: settings.import.maxSheetsPerFile,
    maxRowsPerFile: settings.import.maxRowsPerFile,
    maxColumnsPerSheet: settings.import.maxColumnsPerSheet,
    maxUncompressedMb: settings.import.maxUncompressedMb,
    maxCompressionRatio: settings.import.maxCompressionRatio,
    calculationToleranceRupees: settings.import.calculationToleranceRupees,
    afterApprove: settings.import.afterApprove,
    requireDifferentApprover: Boolean(settings.import.requireDifferentApprover),
    superAdminOnlyMode: Boolean(settings.operations?.superAdminOnlyMode),
    xlsSupported,
    supportedFormats: xlsSupported ? ['XLSX', 'XLS', 'CSV'] : ['XLSX', 'CSV'],
  };
}

function formatSampleDate(isoDate, dateFormat = 'DMY') {
  const [y, m, d] = isoDate.split('-');
  if (dateFormat === 'MDY') return `${m}/${d}/${y}`;
  if (dateFormat === 'ISO') return `${y}-${m}-${d}`;
  return `${d}/${m}/${y}`;
}

function sampleValueForField(fieldKey, rowIdx, tpl) {
  const dateFmt = tpl?.dateFormat || 'DMY';
  const unit = tpl?.defaultUnit || 'QUINTAL';
  const rateUnit = tpl?.rateUnitDefault || unit;
  const vendorFallback = tpl?.vendor?.name || (rowIdx === 0 ? 'Shree Ganesh Agro Industries' : 'Narmada Arhatiya Kendra');
  const map = {
    date: rowIdx === 0 ? formatSampleDate('2026-12-15', dateFmt) : formatSampleDate('2026-12-16', dateFmt),
    vendorName: vendorFallback,
    billNumber: rowIdx === 0 ? 'SG-101' : 'NA-204',
    productName: rowIdx === 0 ? 'HMT Paddy' : '1121 Basmati Paddy',
    category: 'Paddy',
    quantity: rowIdx === 0 ? 25 : 40,
    unit,
    weight: rowIdx === 0 ? 2500 : 4000,
    rate: rowIdx === 0 ? 2450 : 3850,
    rateUnit,
    amount: rowIdx === 0 ? 61250 : 154000,
    loading: rowIdx === 0 ? 500 : 800,
    transportation: rowIdx === 0 ? 1200 : 2000,
    labour: rowIdx === 0 ? 0 : 400,
    commission: 0,
    otherExpenses: 0,
    netAmount: rowIdx === 0 ? 62950 : 157200,
    remarks: rowIdx === 0 ? 'Sample mandi purchase' : 'Sample Lot 2',
  };
  return map[fieldKey] !== undefined ? map[fieldKey] : '';
}

const SAMPLE_COLUMN_ORDER = [
  'date',
  'billNumber',
  'vendorName',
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

function sortColumnMapEntries(colMap) {
  const entries = colMap && typeof colMap === 'object'
    ? Object.entries(colMap).filter(([, header]) => header !== null && header !== undefined && String(header).trim() !== '')
    : [];
  const orderIdx = (key) => {
    const idx = SAMPLE_COLUMN_ORDER.indexOf(key);
    return idx === -1 ? SAMPLE_COLUMN_ORDER.length : idx;
  };
  return entries.sort(([keyA], [keyB]) => {
    const diff = orderIdx(keyA) - orderIdx(keyB);
    return diff !== 0 ? diff : String(keyA).localeCompare(String(keyB));
  });
}

function styleSampleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FF1F2937' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEDEAE0' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  row.eachCell((cell) => {
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD1CCC0' } },
      bottom: { style: 'medium', color: { argb: 'FF303B2E' } },
      left: { style: 'thin', color: { argb: 'FFD1CCC0' } },
      right: { style: 'thin', color: { argb: 'FFD1CCC0' } },
    };
  });
}

function slugifyFilename(name) {
  return String(name || 'template')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'template';
}

async function generateSampleTemplateXlsx({ templateId = null } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mill ERP';

  if (templateId) {
    const tpl = await prisma.importMappingTemplate.findUnique({
      where: { id: templateId },
      include: { vendor: { select: { name: true, code: true } } },
    });
    if (!tpl) {
      throw new AppError('NOT_FOUND', 'Mapping template not found');
    }

    const entries = sortColumnMapEntries(tpl.columnMap);
    const headerRowNum = Math.max(1, Number(tpl.headerRow) || 1);
    const ws = wb.addWorksheet(tpl.sheetNamePattern && tpl.sheetNamePattern.length <= 31 ? tpl.sheetNamePattern.replace(/[*?:\\/[\]]/g, '_') : 'Purchases');

    // Add blank/title rows if template header starts below row 1
    for (let r = 1; r < headerRowNum; r += 1) {
      if (r === 1 && tpl.vendor?.name) {
        ws.addRow([`Vendor: ${tpl.vendor.name}`]);
      } else {
        ws.addRow([]);
      }
    }

    const headers = entries.length > 0
      ? entries.map(([, header]) => String(header).trim())
      : ['Bill Date', 'Bill No', 'Party Name', 'Item Name', 'Quantity', 'Unit', 'Rate', 'Amount', 'Net Amount'];
    const fieldKeys = entries.length > 0
      ? entries.map(([fieldKey]) => fieldKey)
      : ['date', 'billNumber', 'vendorName', 'productName', 'quantity', 'unit', 'rate', 'amount', 'netAmount'];

    ws.addRow(headers);
    styleSampleHeaderRow(ws.getRow(headerRowNum));
    ws.views = [{ state: 'frozen', ySplit: headerRowNum }];

    // Add 2 sample rows aligned with the template's mapped fields
    ws.addRow(fieldKeys.map((fk) => sampleValueForField(fk, 0, tpl)));
    ws.addRow(fieldKeys.map((fk) => sampleValueForField(fk, 1, tpl)));

    // Auto-size columns to fit both header and sample values cleanly
    ws.columns = headers.map((h, i) => {
      const sampleLen = Math.max(
        String(sampleValueForField(fieldKeys[i], 0, tpl) ?? '').length,
        String(sampleValueForField(fieldKeys[i], 1, tpl) ?? '').length
      );
      return { width: Math.max(14, Math.min(36, Math.max(h.length, sampleLen) + 5)) };
    });

    const guide = wb.addWorksheet('Template Info');
    guide.addRow(['Property', 'Value']);
    styleSampleHeaderRow(guide.getRow(1));
    guide.addRow(['Template Name', tpl.name]);
    guide.addRow(['Vendor', tpl.vendor ? `${tpl.vendor.name} (${tpl.vendor.code})` : 'Any Vendor']);
    guide.addRow(['Header Row', headerRowNum]);
    guide.addRow(['Date Format', tpl.dateFormat || 'DMY']);
    guide.addRow(['Grouping Mode', tpl.groupingMode || 'PER_ROW']);
    guide.addRow(['Default Unit', tpl.defaultUnit || 'Product default']);
    guide.addRow(['Rate Unit Default', tpl.rateUnitDefault || 'Same as quantity unit']);
    guide.addRow([]);
    guide.addRow(['Column #', 'Excel Header', 'ERP Field', 'Sample Value']);
    styleSampleHeaderRow(guide.getRow(10));
    headers.forEach((h, i) => {
      guide.addRow([i + 1, h, fieldKeys[i], sampleValueForField(fieldKeys[i], 0, tpl)]);
    });
    guide.columns = [{ width: 10 }, { width: 26 }, { width: 24 }, { width: 32 }];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer: buf,
      filename: `${slugifyFilename(tpl.name)}_sample.xlsx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  const ws = wb.addWorksheet('Purchases');

  const headers = [
    'Bill Date',
    'Bill No',
    'Party Name',
    'Item Name',
    'Quantity',
    'Unit',
    'Rate',
    'Amount',
    'Loading',
    'Transportation',
    'Labour',
    'Commission',
    'Net Amount',
    'Remarks',
  ];
  ws.addRow(headers);
  styleSampleHeaderRow(ws.getRow(1));
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const row1 = [
    '15/12/2026',
    'SG-101',
    'Shree Ganesh Agro Industries',
    'HMT Paddy',
    25,
    'QUINTAL',
    2450,
    61250,
    500,
    1200,
    0,
    0,
    62950,
    'Sample mandi purchase',
  ];
  const row2 = [
    '16/12/2026',
    'NA-204',
    'Narmada Arhatiya Kendra',
    '1121 Basmati Paddy',
    40,
    'QUINTAL',
    3850,
    154000,
    800,
    2000,
    400,
    0,
    157200,
    'Sample Lot 2',
  ];
  ws.addRow(row1);
  ws.addRow(row2);
  ws.columns = headers.map((h, i) => ({
    width: Math.max(13, Math.min(34, Math.max(h.length, String(row1[i]).length, String(row2[i]).length) + 4)),
  }));

  const guide = wb.addWorksheet('Instructions');
  guide.addRow(['Field', 'Required', 'Accepted Values / Format']);
  styleSampleHeaderRow(guide.getRow(1));
  guide.addRow(['Bill Date', 'Yes', 'DD/MM/YYYY, DD-MMM-YYYY, or YYYY-MM-DD (or select date at upload)']);
  guide.addRow(['Bill No', 'Optional', 'Vendor bill/invoice/parchi number (used for grouping & duplicate checks)']);
  guide.addRow(['Party Name', 'Yes (unless chosen at upload)', 'Exact vendor name or saved alias']);
  guide.addRow(['Item Name', 'Yes', 'Exact product/variety name or saved alias']);
  guide.addRow(['Quantity', 'Yes (or Weight)', 'Positive number']);
  guide.addRow(['Unit', 'Yes (or product default)', 'KG, QUINTAL, TON, or BAG']);
  guide.addRow(['Rate', 'Yes (or Amount)', 'Positive number per line unit']);
  guide.columns = [{ width: 20 }, { width: 28 }, { width: 62 }];

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer: buf,
    filename: 'mill_erp_purchase_import_template.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

async function uploadBatch({
  files = [],
  vendorId = null,
  templateId = null,
  defaultDate = null,
  groupingMode = null,
  note = null,
  confirmDuplicateFile = false,
  actorUserId,
  ip = null,
  requestId = null,
}) {
  const settings = await getImportSettings(prisma);
  const maxFiles = settings.import.maxFilesPerUpload || 20;

  if (!Array.isArray(files) || files.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one spreadsheet file is required', [
      { field: 'files', message: 'Attach 1 to 20 files' },
    ]);
  }
  if (files.length > maxFiles) {
    throw new AppError('VALIDATION_ERROR', `Maximum ${maxFiles} files allowed per upload`, [
      { field: 'files', message: `Too many files (max ${maxFiles})` },
    ]);
  }

  if (vendorId) {
    const vendor = await prisma.party.findFirst({ where: { id: vendorId, type: 'VENDOR', isActive: true } });
    if (!vendor) {
      throw new AppError('VALIDATION_ERROR', 'Selected vendor is inactive or not found', [
        { field: 'vendorId', message: 'Invalid active vendor' },
      ]);
    }
  }
  if (templateId) {
    const tpl = await prisma.importMappingTemplate.findFirst({ where: { id: templateId, isActive: true } });
    if (!tpl) {
      throw new AppError('VALIDATION_ERROR', 'Selected mapping template is inactive or not found', [
        { field: 'templateId', message: 'Invalid active template' },
      ]);
    }
  }

  // 1. Inspect every file BEFORE writing any files or DB records
  const inspectedFiles = [];
  for (const file of files) {
    const rawMeta = inspectUploadedSpreadsheet(file.buffer, file.originalname, settings.import);
    const meta = {
      ...rawMeta,
      sha256: rawMeta.sha256 || sha256Hex(file.buffer),
      sizeBytes: rawMeta.sizeBytes || file.buffer.length,
      originalName: rawMeta.originalName || sanitizeOriginalName(file.originalname),
    };
    inspectedFiles.push({ file, meta });
  }

  // 2. Duplicate file checksum check
  if (!confirmDuplicateFile) {
    const hashes = inspectedFiles.map((item) => item.meta.sha256);
    const existing = await prisma.purchaseImportFile.findMany({
      where: {
        sha256: { in: hashes },
        status: { not: 'CANCELLED' },
      },
      select: { id: true, originalName: true, sha256: true, status: true, batch: { select: { batchNumber: true } } },
    });
    if (existing.length > 0) {
      throw new AppError(
        'DUPLICATE_FILE',
        `File "${existing[0].originalName}" has already been uploaded (batch ${existing[0].batch?.batchNumber || ''}). Confirm with confirmDuplicateFile=true to re-upload.`,
        [{ field: 'files', message: 'Duplicate file checksum detected' }],
        null,
        { existingFiles: existing }
      );
    }
  }

  // 3. Persist original untouched files via M0 fileService before opening DB transaction
  const storedAttachments = [];
  try {
    for (const item of inspectedFiles) {
      const att = await fileService.uploadFile({
        file: { buffer: item.file.buffer, originalname: item.file.originalname },
        ownerType: 'PURCHASE_IMPORT_FILE',
        ownerId: requestId || 'import_batch',
        kind: 'spreadsheet',
        actorUserId,
        ip,
        requestId,
      });
      storedAttachments.push({ ...item, attachment: att });
    }
  } catch (err) {
    // Cleanup any partial files uploaded before error
    const driver = getStorageDriver();
    for (const s of storedAttachments) {
      await driver.remove(s.attachment.storedKey).catch(() => {});
    }
    throw err;
  }

  // 4. Create batch, file records, background jobs & domain event in 1 transaction
  const batchResult = await prisma.$transaction(async (tx) => {
    const batchNumber = await nextVoucherNumber(
      tx,
      'IMP',
      new Date(),
      settings.operations.financialYearStartMonth || 4
    );

    const batch = await tx.purchaseImportBatch.create({
      data: {
        batchNumber,
        uploadedById: actorUserId,
        fileCount: storedAttachments.length,
        status: 'UPLOADED',
        note: note ? String(note).trim() : null,
      },
    });

    const uploadOptions = (defaultDate || groupingMode)
      ? { ...(defaultDate ? { defaultDate } : {}), ...(groupingMode ? { groupingMode } : {}) }
      : null;

    const createdFiles = [];
    for (const entry of storedAttachments) {
      const fileRec = await tx.purchaseImportFile.create({
        data: {
          batchId: batch.id,
          originalName: entry.meta.originalName,
          storageKey: entry.attachment.storedKey,
          attachmentId: entry.attachment.id,
          sizeBytes: entry.meta.sizeBytes,
          sha256: entry.meta.sha256,
          mimeDetected: entry.meta.mimeDetected,
          format: entry.meta.format,
          vendorId: vendorId || null,
          templateId: templateId || null,
          detectedHeaderInfo: uploadOptions ? { uploadOptions } : undefined,
          status: 'QUEUED',
          uploadedById: actorUserId,
        },
      });
      createdFiles.push(fileRec);

      await enqueueJob(tx, {
        type: IMPORT_JOB_TYPE,
        payload: {
          fileId: fileRec.id,
          ...(defaultDate ? { defaultDate } : {}),
          ...(groupingMode ? { groupingMode } : {}),
        },
      });
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_UPLOADED',
      entityType: 'purchase_import_batch',
      entityId: batch.id,
      after: {
        batchNumber: batch.batchNumber,
        fileCount: createdFiles.length,
        files: createdFiles.map((f) => ({ id: f.id, originalName: f.originalName, format: f.format })),
      },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.IMPORT_UPLOADED,
      entityType: 'purchase_import_batch',
      entityId: batch.id,
      payload: {
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        fileCount: createdFiles.length,
        uploadedById: actorUserId,
      },
    });

    return {
      ...batch,
      files: createdFiles,
    };
  });

  if (env.WORKER_INLINE && env.NODE_ENV !== 'test') {
    triggerInlineWorker();
  }

  return batchResult;
}

async function listBatches(query = {}, { actorUserId, canViewAll = true } = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(
    query,
    ['uploadedAt', 'batchNumber', 'status'],
    '-uploadedAt'
  );
  const where = {};
  if (!canViewAll) {
    where.uploadedById = actorUserId;
  }
  if (query.status) where.status = query.status;
  if (q) {
    where.OR = [
      { batchNumber: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { files: { some: { originalName: { contains: q, mode: 'insensitive' } } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.purchaseImportBatch.count({ where }),
    prisma.purchaseImportBatch.findMany({
      where,
      skip,
      take,
      orderBy: { uploadedAt: 'desc' },
      include: {
        uploadedBy: { select: { id: true, userCode: true, name: true } },
        files: {
          orderBy: { createdAt: 'asc' },
          include: {
            vendor: { select: { id: true, code: true, name: true } },
            template: { select: { id: true, name: true } },
          },
        },
      },
    }),
  ]);

  return {
    data: items,
    meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

async function getBatchById(id, { actorUserId, canViewAll = true } = {}) {
  const batch = await prisma.purchaseImportBatch.findUnique({
    where: { id },
    include: {
      uploadedBy: { select: { id: true, userCode: true, name: true } },
      files: {
        orderBy: { createdAt: 'asc' },
        include: {
          vendor: { select: { id: true, code: true, name: true } },
          template: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!batch) {
    throw new AppError('NOT_FOUND', 'Import batch not found');
  }
  if (!canViewAll && batch.uploadedById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only view import batches you uploaded');
  }
  return batch;
}

async function assertFileAccess(fileId, { actorUserId, canViewAll = true }) {
  const file = await prisma.purchaseImportFile.findUnique({
    where: { id: fileId },
    include: {
      batch: { select: { id: true, batchNumber: true, uploadedById: true, status: true } },
      vendor: { select: { id: true, code: true, name: true } },
      template: { select: { id: true, name: true, groupingMode: true } },
      uploadedBy: { select: { id: true, userCode: true, name: true } },
    },
  });
  if (!file) {
    throw new AppError('NOT_FOUND', 'Import file not found');
  }
  if (!canViewAll && file.uploadedById !== actorUserId && file.batch?.uploadedById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only access import files you uploaded');
  }
  return file;
}

async function getFileById(id, callerCtx) {
  return assertFileAccess(id, callerCtx);
}

async function getFilePreview(id, callerCtx) {
  const file = await assertFileAccess(id, callerCtx);
  const settings = await getImportSettings(prisma);
  const driver = getStorageDriver();
  let buf = await driver.readBuffer(file.storageKey, file.mimeDetected);
  let fmt = file.format;
  if (fmt === 'XLS') {
    buf = await convertXlsBufferToXlsx(buf, settings.import);
    fmt = 'XLSX';
  }

  const previewCap = 40;
  const wbMeta = fmt === 'CSV'
    ? await readCsvSpreadsheet(buf, { stopAfterRows: previewCap, maxColumnsPerSheet: settings.import.maxColumnsPerSheet })
    : await readXlsxWorkbookStreaming(buf, { maxSheetsPerFile: settings.import.maxSheetsPerFile, stopAfterRows: previewCap, maxColumnsPerSheet: settings.import.maxColumnsPerSheet });

  const [synonyms, templates] = await Promise.all([
    prisma.importFieldSynonym.findMany(),
    prisma.importMappingTemplate.findMany({ where: { isActive: true }, select: { id: true, name: true, vendorId: true, groupingMode: true, columnMap: true } }),
  ]);

  const uploadDefaultDate = file.detectedHeaderInfo?.uploadOptions?.defaultDate || null;
  const sheets = (wbMeta.worksheets || []).map((sheet) => {
    const det = detectHeaderAndMapping(sheet.rows, {
      synonyms,
      minHeaderScore: settings.import.minHeaderScore || 3,
      headerBlockLabels: settings.import.headerBlockLabels,
      fileVendorId: file.vendorId,
      defaultDate: uploadDefaultDate,
    });
    return {
      sheetName: sheet.sheetName,
      date1904: Boolean(wbMeta.date1904),
      merges: sheet.merges || [],
      previewRows: sheet.rows.slice(0, 35).map((r) => ({
        rowNumber: r.rowNumber,
        hidden: Boolean(r.isHidden),
        cells: r.cells.map((c) => sanitizeFormulaCellText(c)),
      })),
      detection: det,
    };
  });

  return {
    file,
    availableFields: IMPORT_FIELD_KEYS,
    availableTemplates: templates,
    sheets,
  };
}

async function applyMapping(fileId, body, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const file = await assertFileAccess(fileId, { actorUserId, canViewAll });
  if (file.status === 'CANCELLED' || file.status === 'COMPLETED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot apply mapping to file in status ${file.status}`);
  }

  let savedTemplateId = file.templateId || null;

  await prisma.$transaction(async (tx) => {
    if (body.saveAsTemplate) {
      // Derive name -> colName map from the column mapping passed (or columnMapping directly if strings)
      const colMapForTpl = {};
      if (body.columnMapping) {
        for (const [fieldKey, val] of Object.entries(body.columnMapping)) {
          if (val !== null && val !== undefined && val !== '') {
            colMapForTpl[fieldKey] = typeof val === 'string' ? val : String(val);
          }
        }
      }
      const tpl = await tx.importMappingTemplate.create({
        data: {
          name: body.templateName || `${file.originalName} Template`,
          vendorId: body.defaultVendorId || file.vendorId || null,
          headerRow: body.headerRow || 1,
          columnMap: body.templateColumnMap || colMapForTpl,
          dateFormat: body.dateFormat || 'DMY',
          groupingMode: body.groupingMode || 'PER_ROW',
          defaultUnit: body.defaultUnit || null,
          rateUnitDefault: body.rateUnitDefault || null,
          vendorSource: body.defaultVendorId || file.vendorId ? 'FILE_VENDOR' : 'COLUMN',
          createdById: actorUserId,
          updatedById: actorUserId,
        },
      });
      savedTemplateId = tpl.id;
    }

    const explicitMapping = {
      headerRowIndex: body.headerRow ? body.headerRow - 1 : 0,
      headerEndRowIndex: body.headerEndRow ? body.headerEndRow - 1 : (body.headerRow ? body.headerRow - 1 : 0),
      columnMapping: body.columnMapping || {},
      groupingMode: body.groupingMode || 'PER_ROW',
      defaultVendorId: body.defaultVendorId || null,
      defaultDate: body.defaultDate || null,
      sheets: body.sheets || null,
      rowOverrides: body.rowOverrides || null,
    };

    await tx.purchaseImportFile.update({
      where: { id: fileId },
      data: {
        status: 'QUEUED',
        templateId: savedTemplateId,
        vendorId: body.defaultVendorId || file.vendorId,
        failureCode: null,
        failureMessage: null,
        progressPercent: 0,
        version: { increment: 1 },
      },
    });

    await enqueueJob(tx, {
      type: IMPORT_JOB_TYPE,
      payload: {
        fileId,
        explicitMapping,
        templateIdOverride: savedTemplateId,
        groupingMode: body.groupingMode || null,
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_MAPPING_APPLIED',
      entityType: 'purchase_import_file',
      entityId: fileId,
      after: {
        headerRow: body.headerRow,
        groupingMode: body.groupingMode,
        savedTemplateId,
      },
      ip,
      requestId,
    });

    await syncBatchStatus(tx, file.batchId);
  });

  if (env.WORKER_INLINE && env.NODE_ENV !== 'test') {
    triggerInlineWorker();
  }

  return getFileById(fileId, { actorUserId, canViewAll });
}

async function reprocessFile(fileId, { groupingMode = null } = {}, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const file = await assertFileAccess(fileId, { actorUserId, canViewAll });
  if (file.status === 'CANCELLED' || file.status === 'COMPLETED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot reprocess file in status ${file.status}`);
  }

  const uploadDefaultDate = file.detectedHeaderInfo?.uploadOptions?.defaultDate || null;
  await prisma.$transaction(async (tx) => {
    await tx.purchaseImportFile.update({
      where: { id: fileId },
      data: {
        status: 'QUEUED',
        failureCode: null,
        failureMessage: null,
        progressPercent: 0,
        version: { increment: 1 },
      },
    });
    await enqueueJob(tx, {
      type: IMPORT_JOB_TYPE,
      payload: {
        fileId,
        groupingMode: groupingMode || file.detectedHeaderInfo?.uploadOptions?.groupingMode || null,
        defaultDate: uploadDefaultDate,
      },
    });
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_REPROCESS_QUEUED',
      entityType: 'purchase_import_file',
      entityId: fileId,
      ip,
      requestId,
    });
    await syncBatchStatus(tx, file.batchId);
  });

  if (env.WORKER_INLINE && env.NODE_ENV !== 'test') {
    triggerInlineWorker();
  }

  return getFileById(fileId, { actorUserId, canViewAll });
}

async function cancelFile(fileId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  const file = await assertFileAccess(fileId, { actorUserId, canViewAll });
  if (file.status === 'COMPLETED' || file.status === 'CANCELLED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot cancel file in status ${file.status}`);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.purchaseImportFile.update({
      where: { id: fileId },
      data: { status: 'CANCELLED', finishedAt: new Date(), version: { increment: 1 } },
    });

    await tx.$executeRaw`
      UPDATE "background_jobs"
      SET "status" = 'CANCELLED', "updated_at" = NOW()
      WHERE "status" = 'QUEUED' AND "payload"->>'fileId' = ${fileId}
    `;

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_FILE_CANCELLED',
      entityType: 'purchase_import_file',
      entityId: fileId,
      before: { status: file.status },
      after: { status: 'CANCELLED' },
      ip,
      requestId,
    });

    await syncBatchStatus(tx, file.batchId);
    return updated;
  });
}

async function deleteCancelledFile(fileId, { actorUserId, actorRoleCode = null, ip = null, requestId = null }) {
  if (actorRoleCode !== 'OW') {
    throw new AppError('FORBIDDEN', 'Only Super Admin / Owner can delete cancelled import files');
  }

  return prisma.$transaction(async (tx) => {
    const file = await tx.purchaseImportFile.findUnique({
      where: { id: fileId },
      select: { id: true, batchId: true, originalName: true, status: true },
    });
    if (!file) {
      throw new AppError('NOT_FOUND', 'Import file not found');
    }
    if (file.status !== 'CANCELLED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Only CANCELLED import files can be deleted (current status: ${file.status})`
      );
    }

    const linkedCount = await tx.purchaseImportGroup.count({
      where: { fileId, purchaseId: { not: null } },
    });
    if (linkedCount > 0) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Cannot delete this import file because one or more groups are already linked to purchase vouchers'
      );
    }

    await tx.purchaseImportRow.deleteMany({ where: { fileId } });
    await tx.purchaseImportGroup.deleteMany({ where: { fileId } });
    await tx.purchaseImportFile.delete({ where: { id: fileId } });

    const remainingFiles = await tx.purchaseImportFile.count({ where: { batchId: file.batchId } });
    if (remainingFiles === 0) {
      await tx.purchaseImportBatch.delete({ where: { id: file.batchId } });
    } else {
      await syncBatchStatus(tx, file.batchId);
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_FILE_DELETED',
      entityType: 'purchase_import_file',
      entityId: fileId,
      before: { originalName: file.originalName, status: file.status, batchId: file.batchId },
      after: null,
      ip,
      requestId,
    });

    return { id: fileId, deleted: true, batchDeleted: remainingFiles === 0 };
  });
}

async function listGroups(query = {}, { actorUserId, canViewAll = true } = {}) {
  const { page, pageSize, skip, take, q } = parsePagination(
    query,
    ['createdAt', 'purchaseDate', 'netPayable', 'status'],
    'createdAt'
  );
  const where = {};
  if (!canViewAll) {
    where.file = { uploadedById: actorUserId };
  }
  if (query.fileId) where.fileId = query.fileId;
  if (query.status) where.status = query.status;
  if (query.vendorId) where.vendorId = query.vendorId;
  if (q) {
    where.OR = [
      { vendorNameRaw: { contains: q, mode: 'insensitive' } },
      { billNumber: { contains: q, mode: 'insensitive' } },
      { vendor: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.purchaseImportGroup.count({ where }),
    prisma.purchaseImportGroup.findMany({
      where,
      skip,
      take,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: {
        vendor: { select: { id: true, code: true, name: true, isActive: true } },
        purchase: { select: { id: true, voucherNumber: true, status: true } },
        rows: { orderBy: { rowNumber: 'asc' } },
      },
    }),
  ]);

  return {
    data: items.map(serializeGroup),
    meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

async function getGroupById(id, { actorUserId, canViewAll = true } = {}) {
  const group = await prisma.purchaseImportGroup.findUnique({
    where: { id },
    include: {
      file: { select: { id: true, batchId: true, originalName: true, uploadedById: true, vendorId: true, templateId: true } },
      vendor: { select: { id: true, code: true, name: true, isActive: true } },
      purchase: { select: { id: true, voucherNumber: true, status: true } },
      approvedBy: { select: { id: true, userCode: true, name: true } },
      rejectedBy: { select: { id: true, userCode: true, name: true } },
      rows: { orderBy: { rowNumber: 'asc' } },
    },
  });
  if (!group) {
    throw new AppError('NOT_FOUND', 'Staged purchase group not found');
  }
  if (!canViewAll && group.file?.uploadedById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only view import groups you uploaded');
  }
  return serializeGroup(group);
}

/**
 * Recomputes a file's summary counts and review/completed status from its current rows & groups.
 */
async function recomputeFileRollup(tx, fileId, { forceStatusFromProcessing = false } = {}) {
  const file = await tx.purchaseImportFile.findUnique({ where: { id: fileId } });
  if (!file) return null;
  const groups = await tx.purchaseImportGroup.findMany({ where: { fileId }, select: { id: true, status: true } });
  const rows = await tx.purchaseImportRow.findMany({
    where: { fileId, groupId: { not: null } },
    select: { id: true, status: true, issues: true, groupId: true },
  });

  const groupStatusById = new Map(groups.map((g) => [g.id, g.status]));
  let totalRows = 0;
  let validRows = 0;
  let warningRows = 0;
  let errorRows = 0;
  let duplicateRows = 0;
  let importedRows = 0;

  for (const r of rows) {
    totalRows += 1;
    const gs = groupStatusById.get(r.groupId);
    if (gs === 'IMPORTED') importedRows += 1;
    if (r.status === 'VALID') validRows += 1;
    else if (r.status === 'WARNING') warningRows += 1;
    else if (r.status === 'ERROR') errorRows += 1;

    if ((r.issues || []).some((i) => i.code === 'DUPLICATE_IN_FILE' || i.code === 'DUPLICATE_EXISTING')) {
      duplicateRows += 1;
    }
  }

  let nextStatus = file.status;
  const lockedStatuses = forceStatusFromProcessing
    ? ['CANCELLED', 'FAILED', 'QUEUED', 'NEEDS_MAPPING']
    : ['CANCELLED', 'FAILED', 'QUEUED', 'PROCESSING', 'NEEDS_MAPPING'];
  if (!lockedStatuses.includes(file.status)) {
    const anyPendingReview = groups.some((g) => ['VALID', 'WARNING', 'ERROR', 'DRAFT_STAGED'].includes(g.status));
    const anyImported = groups.some((g) => g.status === 'IMPORTED');
    if (groups.length > 0 && !anyPendingReview) {
      nextStatus = 'COMPLETED';
    } else if (anyImported) {
      nextStatus = 'PARTIALLY_APPROVED';
    } else {
      nextStatus = 'READY_FOR_REVIEW';
    }
  }

  const updated = await tx.purchaseImportFile.update({
    where: { id: fileId },
    data: {
      totalRows,
      validRows,
      warningRows,
      errorRows,
      duplicateRows,
      importedRows,
      status: nextStatus,
      version: { increment: 1 },
    },
  });
  await syncBatchStatus(tx, file.batchId);
  return updated;
}

/**
 * Revalidates one group cleanly inside tx after row edits or manual triggers.
 */
async function revalidateGroupInTx(tx, groupId, { actorUserId = null, ip = null, requestId = null } = {}) {
  const group = await tx.purchaseImportGroup.findUnique({
    where: { id: groupId },
    include: {
      file: { select: { id: true, vendorId: true, templateId: true, uploadedById: true } },
      rows: { orderBy: { rowNumber: 'asc' } },
    },
  });
  if (!group) throw new AppError('NOT_FOUND', 'Import group not found');
  if (group.status === 'IMPORTED') return group;

  const settings = await getImportSettings(tx);
  const matcherCtx = await loadMatcherContext(tx);
  const template = group.file.templateId
    ? await tx.importMappingTemplate.findUnique({ where: { id: group.file.templateId } })
    : null;
  const rateMedianMap = await loadHistoricalProductRates(
    tx,
    matcherCtx.activeProducts.map((p) => p.id)
  );
  const fyDateCache = new Map();

  const updatedRows = [];
  for (const r of group.rows) {
    const rowMapped = { ...(r.mappedData || {}) };
    const autoProd = await ensureProductForImportRow(tx, rowMapped, {
      matcherCtx,
      actorUserId: actorUserId || group.file.uploadedById || null,
      fileId: group.fileId,
      ip,
      requestId,
    });
    if (autoProd.created && autoProd.product) {
      rowMapped.productId = autoProd.product.id;
    }

    const valRes = await validateStagedRowData(tx, rowMapped, {
      matcherCtx,
      settings,
      fileVendorId: group.file.vendorId,
      template,
      fyDateCache,
      rateMedianMap,
    });
    const updRow = await tx.purchaseImportRow.update({
      where: { id: r.id },
      data: {
        mappedData: valRes.mapped,
        status: valRes.rowStatus,
        issues: valRes.issues,
      },
    });
    updatedRows.push(updRow);
  }

  const preserveSkipOrReject = ['SKIPPED', 'REJECTED'].includes(group.status) ? group.status : null;
  const evalRes = await evaluateGroup(tx, updatedRows, {
    settings,
    inFileSeenKeys: new Set(),
    existingSkipStatus: preserveSkipOrReject,
  });

  await tx.purchaseImportGroup.update({
    where: { id: groupId },
    data: {
      vendorId: evalRes.vendorId,
      vendorNameRaw: evalRes.vendorNameRaw ? String(evalRes.vendorNameRaw).slice(0, 200) : null,
      purchaseDate: evalRes.purchaseDate ? parseCalendarDate(evalRes.purchaseDate) : null,
      billNumber: evalRes.billNumber ? String(evalRes.billNumber).slice(0, 80) : null,
      billDate: evalRes.purchaseDate ? parseCalendarDate(evalRes.purchaseDate) : null,
      status: evalRes.groupStatus,
      subtotal: evalRes.subtotal,
      chargesAdd: evalRes.chargesAdd,
      chargesDeduct: evalRes.chargesDeduct,
      taxTotal: evalRes.taxTotal,
      roundOff: evalRes.roundOff,
      netPayable: evalRes.netPayable,
      sheetNetAmount: evalRes.sheetAmountTotal,
      charges: evalRes.charges,
      issues: evalRes.groupIssues,
      errorCount: evalRes.groupIssues.filter((i) => i.severity === 'ERROR').length,
      warningCount: evalRes.groupIssues.filter((i) => i.severity === 'WARNING').length,
      version: { increment: 1 },
    },
  });

  await recomputeFileRollup(tx, group.fileId);

  return tx.purchaseImportGroup.findUnique({
    where: { id: groupId },
    include: {
      vendor: { select: { id: true, code: true, name: true, isActive: true } },
      purchase: { select: { id: true, voucherNumber: true, status: true } },
      rows: { orderBy: { rowNumber: 'asc' } },
    },
  });
}

async function editRow(rowId, body, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.purchaseImportRow.findUnique({
      where: { id: rowId },
      include: {
        group: true,
        file: { select: { id: true, uploadedById: true } },
      },
    });
    if (!row || !row.groupId) {
      throw new AppError('NOT_FOUND', 'Staged row not found');
    }
    if (!canViewAll && row.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only edit import rows you uploaded');
    }
    if (row.group.status === 'IMPORTED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Cannot edit rows of an already approved/imported purchase');
    }
    if (body.version !== undefined && body.version !== row.version) {
      throw new AppError('CONFLICT', 'Row was modified concurrently. Refresh and try again.');
    }

    const oldMapped = { ...(row.mappedData || {}) };
    const nextMapped = { ...oldMapped };

    const FIELD_MAP = [
      ['vendorId', 'vendorId'],
      ['vendorName', 'vendorNameRaw'],
      ['purchaseDate', 'purchaseDateRaw'],
      ['billNumber', 'billNumber'],
      ['productId', 'productId'],
      ['productName', 'productNameRaw'],
      ['unit', 'unitRaw'],
      ['bagWeightKg', 'bagWeightKg'],
      ['quantity', 'quantityRaw'],
      ['rate', 'rateRaw'],
      ['rateUnit', 'rateUnitRaw'],
      ['amount', 'sheetAmountRaw'],
      ['loading', 'loadingRaw'],
      ['transportation', 'transportationRaw'],
      ['labour', 'labourRaw'],
      ['commission', 'commissionRaw'],
      ['otherExpenses', 'otherExpensesRaw'],
      ['netAmount', 'sheetNetAmountRaw'],
      ['remarks', 'remarks'],
    ];

    const editLogs = [];
    for (const [apiField, mappedKey] of FIELD_MAP) {
      if (body[apiField] !== undefined) {
        const oldVal = oldMapped[mappedKey] ?? null;
        const newVal = body[apiField];
        if (String(oldVal ?? '') !== String(newVal ?? '')) {
          editLogs.push({
            rowId: row.id,
            fileId: row.fileId,
            sheetName: row.sheetName,
            rowNumber: row.rowNumber,
            field: apiField,
            oldValue: oldVal,
            newValue: newVal,
            editedById: actorUserId,
          });
        }
        nextMapped[mappedKey] = newVal;
        if (apiField === 'unit') {
          nextMapped.unit = body.unit;
        }
        if (apiField === 'rateUnit') {
          nextMapped.rateUnit = body.rateUnit;
        }
      }
    }

    if (editLogs.length === 0) {
      return getGroupById(row.groupId, { actorUserId, canViewAll });
    }

    await tx.purchaseImportRowEdit.createMany({ data: editLogs });

    await tx.purchaseImportRow.update({
      where: { id: rowId },
      data: {
        mappedData: nextMapped,
        editedById: actorUserId,
        editedAt: new Date(),
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_ROW_EDITED',
      entityType: 'purchase_import_row',
      entityId: rowId,
      after: { fieldsEdited: editLogs.map((e) => e.field) },
      ip,
      requestId,
    });

    const refreshed = await revalidateGroupInTx(tx, row.groupId);
    return serializeGroup(refreshed);
  }, APPROVE_TX_OPTS);
}

async function matchRowEntity(rowId, { vendorId = null, productId = null, remember = false, actorUserId, canViewAll = true, ip = null, requestId = null }) {
  if (!vendorId && !productId) {
    throw new AppError('VALIDATION_ERROR', 'Provide vendorId and/or productId to match');
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.purchaseImportRow.findUnique({
      where: { id: rowId },
      include: { group: true, file: { select: { id: true, uploadedById: true } } },
    });
    if (!row || !row.groupId) {
      throw new AppError('NOT_FOUND', 'Staged row not found');
    }
    if (!canViewAll && row.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only match import rows you uploaded');
    }
    if (row.group.status === 'IMPORTED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Cannot modify an already imported group');
    }

    const oldMapped = { ...(row.mappedData || {}) };
    const nextMapped = { ...oldMapped };
    const editLogs = [];
    const affectedGroupIds = new Set([row.groupId]);

    if (vendorId) {
      const v = await tx.party.findFirst({ where: { id: vendorId, type: 'VENDOR', isActive: true } });
      if (!v) throw new AppError('VALIDATION_ERROR', 'Active vendor not found');
      editLogs.push({
        rowId: row.id,
        fileId: row.fileId,
        sheetName: row.sheetName,
        rowNumber: row.rowNumber,
        field: 'vendorId',
        oldValue: oldMapped.vendorId || null,
        newValue: vendorId,
        editedById: actorUserId,
      });
      nextMapped.vendorId = vendorId;

      if (remember && oldMapped.vendorNameRaw) {
        const aliasText = String(oldMapped.vendorNameRaw).trim();
        const existingAlias = await tx.vendorAlias.findFirst({
          where: { alias: { equals: aliasText, mode: 'insensitive' } },
        });
        if (!existingAlias) {
          await tx.vendorAlias.create({
            data: { partyId: vendorId, alias: aliasText, createdById: actorUserId, createdFrom: 'REVIEW_LEARNED' },
          });
        }
        // Immediately propagate to sibling unresolved rows in the same file matching this raw name
        const targetNorm = normalizeEntityName(aliasText);
        const siblingRows = await tx.purchaseImportRow.findMany({
          where: { fileId: row.fileId, id: { not: row.id }, groupId: { not: null } },
          include: { group: { select: { status: true } } },
        });
        for (const sib of siblingRows) {
          if (sib.group?.status === 'IMPORTED') continue;
          const sibRaw = normalizeEntityName(sib.mappedData?.vendorNameRaw);
          if (sibRaw === targetNorm && !sib.mappedData?.vendorId) {
            await tx.purchaseImportRow.update({
              where: { id: sib.id },
              data: { mappedData: { ...(sib.mappedData || {}), vendorId }, editedById: actorUserId, editedAt: new Date() },
            });
            affectedGroupIds.add(sib.groupId);
          }
        }
      }
    }

    if (productId) {
      const p = await tx.product.findFirst({ where: { id: productId, isActive: true } });
      if (!p) throw new AppError('VALIDATION_ERROR', 'Active product not found');
      editLogs.push({
        rowId: row.id,
        fileId: row.fileId,
        sheetName: row.sheetName,
        rowNumber: row.rowNumber,
        field: 'productId',
        oldValue: oldMapped.productId || null,
        newValue: productId,
        editedById: actorUserId,
      });
      nextMapped.productId = productId;

      if (remember && oldMapped.productNameRaw) {
        const aliasText = String(oldMapped.productNameRaw).trim();
        const existingAlias = await tx.productAlias.findFirst({
          where: { alias: { equals: aliasText, mode: 'insensitive' } },
        });
        if (!existingAlias) {
          await tx.productAlias.create({
            data: { productId, alias: aliasText, createdById: actorUserId, createdFrom: 'REVIEW_LEARNED' },
          });
        }
        const targetNorm = normalizeEntityName(aliasText);
        const siblingRows = await tx.purchaseImportRow.findMany({
          where: { fileId: row.fileId, id: { not: row.id }, groupId: { not: null } },
          include: { group: { select: { status: true } } },
        });
        for (const sib of siblingRows) {
          if (sib.group?.status === 'IMPORTED') continue;
          const sibRaw = normalizeEntityName(sib.mappedData?.productNameRaw);
          if (sibRaw === targetNorm && !sib.mappedData?.productId) {
            await tx.purchaseImportRow.update({
              where: { id: sib.id },
              data: { mappedData: { ...(sib.mappedData || {}), productId }, editedById: actorUserId, editedAt: new Date() },
            });
            affectedGroupIds.add(sib.groupId);
          }
        }
      }
    }

    await tx.purchaseImportRowEdit.createMany({ data: editLogs });
    await tx.purchaseImportRow.update({
      where: { id: rowId },
      data: {
        mappedData: nextMapped,
        editedById: actorUserId,
        editedAt: new Date(),
        version: { increment: 1 },
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_ENTITY_MATCHED',
      entityType: 'purchase_import_row',
      entityId: rowId,
      after: { vendorId, productId, remember, affectedGroupsCount: affectedGroupIds.size },
      ip,
      requestId,
    });

    let primaryGroup = null;
    for (const gid of affectedGroupIds) {
      const updated = await revalidateGroupInTx(tx, gid);
      if (gid === row.groupId) {
        primaryGroup = updated;
      }
    }

    return serializeGroup(primaryGroup);
  }, APPROVE_TX_OPTS);
}

async function skipGroup(groupId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const group = await tx.purchaseImportGroup.findUnique({
      where: { id: groupId },
      include: { file: { select: { uploadedById: true } } },
    });
    if (!group) throw new AppError('NOT_FOUND', 'Staged group not found');
    if (!canViewAll && group.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only skip groups you uploaded');
    }
    if (group.status === 'IMPORTED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Cannot skip an already imported group');
    }

    await tx.purchaseImportGroup.update({
      where: { id: groupId },
      data: { status: 'SKIPPED', version: { increment: 1 } },
    });
    await recomputeFileRollup(tx, group.fileId);
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_GROUP_SKIPPED',
      entityType: 'purchase_import_group',
      entityId: groupId,
      before: { status: group.status },
      after: { status: 'SKIPPED' },
      ip,
      requestId,
    });
    return getGroupById(groupId, { actorUserId, canViewAll });
  });
}

async function unskipGroup(groupId, { actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const group = await tx.purchaseImportGroup.findUnique({
      where: { id: groupId },
      include: { file: { select: { uploadedById: true } } },
    });
    if (!group) throw new AppError('NOT_FOUND', 'Staged group not found');
    if (!canViewAll && group.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only unskip groups you uploaded');
    }
    if (group.status !== 'SKIPPED' && group.status !== 'REJECTED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Group is in status ${group.status}, not SKIPPED or REJECTED`);
    }

    await tx.purchaseImportGroup.update({
      where: { id: groupId },
      data: { status: 'DRAFT_STAGED', rejectedById: null, rejectedAt: null, rejectReason: null },
    });
    const refreshed = await revalidateGroupInTx(tx, groupId);
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_GROUP_UNSKIPPED',
      entityType: 'purchase_import_group',
      entityId: groupId,
      before: { status: group.status },
      after: { status: refreshed.status },
      ip,
      requestId,
    });
    return serializeGroup(refreshed);
  });
}

async function rejectGroup(groupId, { reason, actorUserId, canViewAll = true, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const group = await tx.purchaseImportGroup.findUnique({
      where: { id: groupId },
      include: { file: { select: { uploadedById: true } } },
    });
    if (!group) throw new AppError('NOT_FOUND', 'Staged group not found');
    if (!canViewAll && group.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only reject groups you uploaded');
    }
    if (group.status === 'IMPORTED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Cannot reject an already imported group');
    }

    await tx.purchaseImportGroup.update({
      where: { id: groupId },
      data: {
        status: 'REJECTED',
        rejectedById: actorUserId,
        rejectedAt: new Date(),
        rejectReason: reason,
        version: { increment: 1 },
      },
    });
    await recomputeFileRollup(tx, group.fileId);
    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_GROUP_REJECTED',
      entityType: 'purchase_import_group',
      entityId: groupId,
      before: { status: group.status },
      after: { status: 'REJECTED', reason },
      ip,
      requestId,
    });
    return getGroupById(groupId, { actorUserId, canViewAll });
  });
}

async function revalidateGroup(groupId, { actorUserId, canViewAll = true }) {
  return prisma.$transaction(async (tx) => {
    const group = await tx.purchaseImportGroup.findUnique({
      where: { id: groupId },
      include: { file: { select: { uploadedById: true } } },
    });
    if (!group) throw new AppError('NOT_FOUND', 'Staged group not found');
    if (!canViewAll && group.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'Forbidden');
    }
    const refreshed = await revalidateGroupInTx(tx, groupId);
    return serializeGroup(refreshed);
  });
}

async function approveGroup(
  groupId,
  {
    acknowledgeWarnings = false,
    useCalculated = false,
    confirmDuplicate = false,
    actorUserId,
    actorRoleCode = null,
    canViewAll = true,
    ip = null,
    requestId = null,
    preloadedSettings = null,
    preloadedMatcherCtx = null,
    preloadedRateMedianMap = null,
    preloadedFyDateCache = null,
    skipRollup = false,
  }
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT "id", "status", "purchase_id" FROM "purchase_import_groups" WHERE "id" = ${groupId}::uuid FOR UPDATE
    `;
    if (!locked || locked.length === 0) {
      throw new AppError('NOT_FOUND', 'Staged import group not found');
    }
    if (locked[0].purchase_id || locked[0].status === 'IMPORTED') {
      throw new AppError(
        'CONFLICT',
        'This staged purchase has already been approved and imported',
        [{ field: 'groupId', message: 'Duplicate import approval blocked' }],
        null,
        { purchaseId: locked[0].purchase_id }
      );
    }

    const group = await tx.purchaseImportGroup.findUnique({
      where: { id: groupId },
      include: {
        file: true,
        rows: { orderBy: { rowNumber: 'asc' } },
      },
    });
    if (!canViewAll && group.file?.uploadedById !== actorUserId) {
      throw new AppError('FORBIDDEN', 'You can only approve import groups you uploaded');
    }
    if (['SKIPPED', 'REJECTED', 'FAILED'].includes(group.status)) {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot approve group in status ${group.status}`);
    }

    const settings = preloadedSettings || await getImportSettings(tx);
    const isSuperAdminSelfApprove = Boolean(
      settings.operations?.superAdminOnlyMode && actorRoleCode === 'OW'
    );
    if (settings.import.requireDifferentApprover && !isSuperAdminSelfApprove && group.file.uploadedById === actorUserId) {
      throw new AppError('FORBIDDEN', 'Import settings require a different approver than the uploader');
    }

    // Re-validate fresh inside this approval transaction before posting (reusing preloaded caches in bulk mode).
    // Never run Promise.all against a single Prisma tx client; pg executes one query at a time per connection.
    const matcherCtx = preloadedMatcherCtx || await loadMatcherContext(tx);
    const rateMedianMap = preloadedRateMedianMap || await loadHistoricalProductRates(
      tx,
      group.rows.map((r) => r.mappedData?.productId).filter(Boolean)
    );
    const fyDateCache = preloadedFyDateCache || new Map();
    const revalidatedRows = [];
    for (const r of group.rows) {
      const valRes = await validateStagedRowData(tx, r.mappedData || {}, {
        matcherCtx,
        settings,
        fileVendorId: group.file.vendorId,
        fyDateCache,
        rateMedianMap,
      });
      const unchanged =
        r.status === valRes.rowStatus &&
        JSON.stringify(r.issues || []) === JSON.stringify(valRes.issues || []) &&
        JSON.stringify(r.mappedData || {}) === JSON.stringify(valRes.mapped || {});
      if (!unchanged) {
        await tx.purchaseImportRow.update({
          where: { id: r.id },
          data: { mappedData: valRes.mapped, status: valRes.rowStatus, issues: valRes.issues },
        });
      }
      revalidatedRows.push({ ...r, mappedData: valRes.mapped, status: valRes.rowStatus, issues: valRes.issues });
    }

    const evalRes = await evaluateGroup(tx, revalidatedRows, {
      settings,
      inFileSeenKeys: new Set(),
    });

    const errorIssues = evalRes.groupIssues.filter((i) => i.severity === 'ERROR');
    if (errorIssues.length > 0) {
      const periodErr = errorIssues.find((i) => i.code === 'PERIOD_LOCKED');
      if (periodErr) {
        throw new AppError('PERIOD_LOCKED', periodErr.message);
      }
      throw new AppError(
        'VALIDATION_ERROR',
        `Cannot approve group with ${errorIssues.length} error(s): ${errorIssues[0].message}`,
        errorIssues.map((e) => ({ field: e.field || 'row', message: e.message }))
      );
    }

    const warnIssues = evalRes.groupIssues.filter((i) => i.severity === 'WARNING');
    const hasCalcMismatch = warnIssues.some((i) => i.code === 'CALCULATION_MISMATCH');
    if (hasCalcMismatch && !useCalculated) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Sheet amount differs from quantity × rate. Review and either edit the row or pass useCalculated=true to accept calculated totals.',
        [{ field: 'useCalculated', message: 'Calculation mismatch requires confirmation' }]
      );
    }

    const nonCalcWarnings = warnIssues.filter((i) => i.code !== 'CALCULATION_MISMATCH');
    if (nonCalcWarnings.length > 0 && !acknowledgeWarnings) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Group has ${nonCalcWarnings.length} warning(s). Review and pass acknowledgeWarnings=true to proceed.`,
        nonCalcWarnings.map((w) => ({ field: w.field || 'warning', message: w.message }))
      );
    }

    const linesInput = revalidatedRows.map((r) => ({
      productId: r.mappedData.productId,
      quantity: r.mappedData.quantity,
      unit: r.mappedData.unit,
      bagWeightKg: r.mappedData.bagWeightKg || null,
      rate: r.mappedData.rate,
      taxRate: '0',
      remarks: r.mappedData.remarks || null,
    }));

    const chargesInput = (evalRes.charges || []).map((c) => ({
      chargeType: c.chargeType,
      amount: c.amount,
      direction: c.direction,
    }));

    // Attribute the real Purchase voucher to the Excel uploader (maker) so the reviewer (PM/OW)
    // can legitimately perform Level 1 approval without tripping maker-checker.
    const creatorUserId = group.file?.uploadedById || actorUserId;

    // Create M3 Purchase inside THIS same transaction
    const createdPurchase = await createPurchaseInTx(
      tx,
      {
        vendorId: evalRes.vendorId,
        purchaseDate: evalRes.purchaseDate,
        billNumber: evalRes.billNumber,
        billDate: evalRes.purchaseDate,
        remarks: `Imported from ${group.file.originalName} (${group.sheetName})`,
        source: 'EXCEL_IMPORT',
        importRowId: revalidatedRows[0].id,
        confirmDuplicate: Boolean(confirmDuplicate || acknowledgeWarnings),
        lines: linesInput,
        charges: chargesInput,
      },
      { actorUserId: creatorUserId, ip, requestId }
    );

    // Link group to the created Purchase BEFORE submit so fetchFullPurchase includes the import source attachment
    await tx.purchaseImportGroup.update({
      where: { id: groupId },
      data: {
        status: 'IMPORTED',
        purchaseId: createdPurchase.id,
        subtotal: evalRes.subtotal,
        chargesAdd: evalRes.chargesAdd,
        chargesDeduct: evalRes.chargesDeduct,
        taxTotal: evalRes.taxTotal,
        roundOff: evalRes.roundOff,
        netPayable: evalRes.netPayable,
        useCalculatedTotals: Boolean(useCalculated),
        approvedById: actorUserId,
        approvedAt: new Date(),
        version: { increment: 1 },
      },
    });

    let finalPurchase = createdPurchase;
    if ((settings.import.afterApprove || 'SUBMIT') === 'SUBMIT' || isSuperAdminSelfApprove) {
      finalPurchase = await submitPurchaseInTx(
        tx,
        createdPurchase.id,
        { confirmDuplicate: Boolean(confirmDuplicate || acknowledgeWarnings) },
        { actorUserId: creatorUserId, actorRoleCode, canViewAll: true, ip, requestId }
      );
    } else if (group.file.attachmentId) {
      const origAtt = await tx.attachment.findUnique({ where: { id: group.file.attachmentId } });
      if (origAtt) {
        finalPurchase.attachments = [{ ...origAtt, kind: 'excel_import_source', importFileId: group.file.id }];
      }
    }

    if (!skipRollup) {
      await recomputeFileRollup(tx, group.fileId);
    }

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PURCHASE_IMPORT_GROUP_APPROVED',
      entityType: 'purchase_import_group',
      entityId: groupId,
      after: {
        purchaseId: finalPurchase.id,
        voucherNumber: finalPurchase.voucherNumber,
        purchaseStatus: finalPurchase.status,
        netPayable: finalPurchase.netPayable,
      },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.IMPORT_APPROVED,
      entityType: 'purchase_import_group',
      entityId: groupId,
      payload: {
        groupId,
        fileId: group.fileId,
        purchaseId: finalPurchase.id,
        voucherNumber: finalPurchase.voucherNumber,
        netPayable: finalPurchase.netPayable,
      },
    });

    return {
      groupId,
      status: 'IMPORTED',
      purchase: finalPurchase,
    };
  }, APPROVE_TX_OPTS);
}

async function executeBulkApproveFile(
  fileId,
  { includeWarnings = false, acknowledgeWarnings = false, useCalculated = false, confirmDuplicate = false, actorUserId, actorRoleCode = null, canViewAll = true, ip = null, requestId = null }
) {
  const [file, settings] = await Promise.all([
    assertFileAccess(fileId, { actorUserId, canViewAll }),
    getImportSettings(prisma),
  ]);

  const groups = await prisma.purchaseImportGroup.findMany({
    where: {
      fileId: file.id,
      status: { in: includeWarnings ? ['VALID', 'WARNING'] : ['VALID'] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, status: true, rows: { select: { mappedData: true } } },
  });

  const imported = [];
  const skipped = [];
  const failed = [];

  const isSuperAdminSelfApprove = Boolean(
    settings.operations?.superAdminOnlyMode && actorRoleCode === 'OW'
  );
  if (settings.import.requireDifferentApprover && !isSuperAdminSelfApprove && file.uploadedById === actorUserId) {
    for (const g of groups) {
      failed.push({
        groupId: g.id,
        code: 'FORBIDDEN',
        message: 'Import settings require a different approver than the uploader',
      });
    }
    await recomputeFileRollup(prisma, file.id, { forceStatusFromProcessing: true });
    const updatedFile = await getFileById(file.id, { actorUserId, canViewAll });
    return {
      file: updatedFile,
      summary: {
        attemptedCount: groups.length,
        importedCount: 0,
        skippedCount: 0,
        failedCount: failed.length,
      },
      imported,
      skipped,
      failed,
    };
  }

  // Preload shared lookup data ONCE instead of repeating per group
  const allProductIds = groups.flatMap((g) =>
    (g.rows || []).map((r) => r.mappedData?.productId).filter(Boolean)
  );
  const [matcherCtx, rateMedianMap] = await Promise.all([
    loadMatcherContext(prisma),
    loadHistoricalProductRates(prisma, allProductIds),
  ]);
  const fyDateCache = new Map();

  for (const g of groups) {
    try {
      const res = await approveGroup(g.id, {
        acknowledgeWarnings: Boolean(acknowledgeWarnings || includeWarnings),
        useCalculated: Boolean(useCalculated),
        confirmDuplicate: Boolean(confirmDuplicate || acknowledgeWarnings || includeWarnings),
        actorUserId,
        actorRoleCode,
        canViewAll,
        ip,
        requestId,
        preloadedSettings: settings,
        preloadedMatcherCtx: matcherCtx,
        preloadedRateMedianMap: rateMedianMap,
        preloadedFyDateCache: fyDateCache,
        skipRollup: true,
      });
      imported.push(res);
    } catch (err) {
      if (err.code === 'CONFLICT') {
        skipped.push({ groupId: g.id, reason: err.message });
      } else {
        failed.push({ groupId: g.id, code: err.code || 'ERROR', message: err.message });
      }
    }
  }

  await recomputeFileRollup(prisma, file.id, { forceStatusFromProcessing: true });

  const updatedFile = await getFileById(file.id, { actorUserId, canViewAll });
  return {
    file: updatedFile,
    summary: {
      attemptedCount: groups.length,
      importedCount: imported.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
    },
    imported,
    skipped,
    failed,
  };
}

registerJobHandler(
  BULK_APPROVE_JOB_TYPE,
  async (job) => {
    const payload = job.payload || {};
    try {
      return await executeBulkApproveFile(payload.fileId, {
        includeWarnings: Boolean(payload.includeWarnings),
        acknowledgeWarnings: Boolean(payload.acknowledgeWarnings),
        useCalculated: Boolean(payload.useCalculated),
        confirmDuplicate: Boolean(payload.confirmDuplicate),
        actorUserId: payload.actorUserId,
        actorRoleCode: payload.actorRoleCode || null,
        canViewAll: Boolean(payload.canViewAll),
        ip: payload.ip || null,
        requestId: payload.requestId || null,
      });
    } finally {
      await recomputeFileRollup(prisma, payload.fileId, { forceStatusFromProcessing: true }).catch(() => {});
    }
  },
  async (job) => {
    if (job?.payload?.fileId) {
      await recomputeFileRollup(prisma, job.payload.fileId, { forceStatusFromProcessing: true }).catch(() => {});
    }
  }
);

async function bulkApproveFile(
  fileId,
  {
    includeWarnings = false,
    acknowledgeWarnings = false,
    useCalculated = false,
    confirmDuplicate = false,
    sync = false,
    actorUserId,
    actorRoleCode = null,
    canViewAll = true,
    ip = null,
    requestId = null,
  }
) {
  if (sync) {
    return executeBulkApproveFile(fileId, {
      includeWarnings,
      acknowledgeWarnings,
      useCalculated,
      confirmDuplicate,
      actorUserId,
      actorRoleCode,
      canViewAll,
      ip,
      requestId,
    });
  }

  const eligibleStatuses = includeWarnings ? ['VALID', 'WARNING'] : ['VALID'];
  const [file, settings, groups] = await Promise.all([
    assertFileAccess(fileId, { actorUserId, canViewAll }),
    getImportSettings(prisma),
    prisma.purchaseImportGroup.findMany({
      where: { fileId, status: { in: eligibleStatuses } },
      select: { id: true },
    }),
  ]);

  const isSuperAdminSelfApprove = Boolean(
    settings.operations?.superAdminOnlyMode && actorRoleCode === 'OW'
  );
  // Fail fast immediately when maker-checker blocks this user
  if (settings.import.requireDifferentApprover && !isSuperAdminSelfApprove && file.uploadedById === actorUserId) {
    return {
      file,
      summary: {
        attemptedCount: groups.length,
        importedCount: 0,
        skippedCount: 0,
        failedCount: groups.length,
      },
      imported: [],
      skipped: [],
      failed: groups.map((g) => ({
        groupId: g.id,
        code: 'FORBIDDEN',
        message: 'Import settings require a different approver than the uploader',
      })),
    };
  }

  if (groups.length === 0) {
    return {
      file,
      summary: { attemptedCount: 0, importedCount: 0, skippedCount: 0, failedCount: 0 },
      imported: [],
      skipped: [],
      failed: [],
    };
  }

  // Single-group bulk approval runs inline so the browser finishes in 1 request with zero polling.
  if (groups.length === 1) {
    return executeBulkApproveFile(fileId, {
      includeWarnings,
      acknowledgeWarnings,
      useCalculated,
      confirmDuplicate,
      actorUserId,
      actorRoleCode,
      canViewAll,
      ip,
      requestId,
    });
  }

  // Enqueue bulk approval so HTTP responds immediately (< 300ms) while worker creates purchases safely
  await prisma.$transaction(async (tx) => {
    await tx.purchaseImportFile.update({
      where: { id: file.id },
      data: { status: 'PROCESSING', updatedAt: new Date() },
    });
    await enqueueJob(tx, {
      type: BULK_APPROVE_JOB_TYPE,
      payload: {
        fileId: file.id,
        includeWarnings: Boolean(includeWarnings),
        acknowledgeWarnings: Boolean(acknowledgeWarnings || includeWarnings),
        useCalculated: Boolean(useCalculated),
        confirmDuplicate: Boolean(confirmDuplicate || acknowledgeWarnings || includeWarnings),
        actorUserId,
        actorRoleCode,
        canViewAll: Boolean(canViewAll),
        ip,
        requestId,
      },
      maxAttempts: 1,
    });
  });

  triggerInlineWorker();

  return {
    file: { ...file, status: 'PROCESSING' },
    jobQueued: true,
    summary: {
      attemptedCount: groups.length,
      importedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      queued: true,
    },
    imported: [],
    skipped: [],
    failed: [],
  };
}

async function getOriginalDownloadUrl(fileId, callerCtx) {
  const file = await assertFileAccess(fileId, callerCtx);
  if (file.attachmentId) {
    return fileService.getSignedDownloadUrl(file.attachmentId);
  }
  const driver = getStorageDriver();
  return driver.getSignedUrl(file.storageKey, {
    mimeType: file.mimeDetected,
    originalName: file.originalName,
  });
}

async function generateErrorReportXlsx(fileId, callerCtx) {
  const file = await assertFileAccess(fileId, callerCtx);
  const rows = await prisma.purchaseImportRow.findMany({
    where: { fileId },
    orderBy: [{ sheetName: 'asc' }, { rowNumber: 'asc' }],
    include: {
      group: { select: { status: true, issues: true } },
    },
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mill ERP';

  const summary = wb.addWorksheet('Summary');
  summary.addRow(['File Name', sanitizeExportCell(file.originalName)]);
  summary.addRow(['Batch Number', sanitizeExportCell(file.batch?.batchNumber || '')]);
  summary.addRow(['Status', sanitizeExportCell(file.status)]);
  summary.addRow(['Total Data Rows', file.totalRows]);
  summary.addRow(['Valid Rows', file.validRows]);
  summary.addRow(['Warning Rows', file.warningRows]);
  summary.addRow(['Error Rows', file.errorRows]);
  summary.addRow(['Duplicate Rows', file.duplicateRows]);
  summary.addRow(['Imported Rows', file.importedRows]);

  const ws = wb.addWorksheet('Row Issues');
  ws.addRow([
    'Sheet',
    'Row #',
    'Group Status',
    'Row Status',
    'Vendor Raw',
    'Date Raw',
    'Bill No',
    'Product Raw',
    'Qty',
    'Unit',
    'Rate',
    'Issue Codes',
    'Messages',
    'Suggestions',
  ]);
  ws.getRow(1).font = { bold: true };

  for (const r of rows) {
    const m = r.mappedData || {};
    const combinedIssues = [...(r.issues || []), ...((r.group?.issues || []).filter((gi) => !gi.rowNumber || gi.rowNumber === r.rowNumber))];
    if (combinedIssues.length === 0 && r.status === 'VALID') continue;

    const codes = combinedIssues.map((i) => i.code).join(', ');
    const messages = combinedIssues.map((i) => `[${i.severity}] ${i.message}`).join(' | ');
    const suggestions = combinedIssues
      .filter((i) => i.suggestion)
      .map((i) => (Array.isArray(i.suggestion) ? i.suggestion.map((s) => s.name).join('/') : JSON.stringify(i.suggestion)))
      .join(' | ');

    ws.addRow([
      sanitizeExportCell(r.sheetName),
      r.rowNumber,
      sanitizeExportCell(r.group?.status || 'SKIPPED'),
      sanitizeExportCell(r.status),
      sanitizeExportCell(m.vendorNameRaw || ''),
      sanitizeExportCell(m.purchaseDateRaw || ''),
      sanitizeExportCell(m.billNumber || ''),
      sanitizeExportCell(m.productNameRaw || ''),
      sanitizeExportCell(m.quantityRaw || ''),
      sanitizeExportCell(m.unitRaw || m.unit || ''),
      sanitizeExportCell(m.rateRaw || ''),
      sanitizeExportCell(codes),
      sanitizeExportCell(messages),
      sanitizeExportCell(suggestions),
    ]);
  }

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const base = file.originalName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  return {
    buffer,
    filename: `${base}_error_report.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

module.exports = {
  getLimits,
  generateSampleTemplateXlsx,
  uploadBatch,
  listBatches,
  getBatchById,
  getFileById,
  getFilePreview,
  applyMapping,
  reprocessFile,
  cancelFile,
  deleteCancelledFile,
  listGroups,
  getGroupById,
  editRow,
  matchRowEntity,
  skipGroup,
  unskipGroup,
  rejectGroup,
  revalidateGroup,
  approveGroup,
  bulkApproveFile,
  getOriginalDownloadUrl,
  generateErrorReportXlsx,
  sanitizeExportCell,
};
