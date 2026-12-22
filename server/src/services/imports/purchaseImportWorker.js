const crypto = require('crypto');
const { prisma } = require('../../lib/prisma');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { registerJobHandler } = require('../jobs/jobQueueService');
const { parseCalendarDate } = require('../../utils/dates');
const { convertXlsBufferToXlsx } = require('./spreadsheetSafety');
const { readXlsxWorkbookStreaming, readCsvSpreadsheet, extractXlsxArchiveMetadata } = require('./spreadsheetReader');
const { detectHeaderAndMapping } = require('./headerMapper');
const {
  unwrapCellValue,
  isBlankRow,
  isSummaryRow,
  sanitizeFormulaCellText,
} = require('./valueNormalizer');
const { loadMatcherContext, ensureProductForImportRow } = require('./importMatcher');
const {
  getImportSettings,
  loadHistoricalProductRates,
  preloadDuplicatePurchaseIndex,
  validateStagedRowData,
  buildGroupKey,
  evaluateGroup,
} = require('./importValidator');

const IMPORT_JOB_TYPE = 'PURCHASE_IMPORT_PROCESS';
const WORKER_TX_OPTS = { maxWait: 10000, timeout: 60000 };
const DOC_SHEET_NAME_REGEX = /^(instructions?|guide|help|readme|notes?|summary|dashboard|overview|charts?|index|cover|pivot)$/i;

async function syncBatchStatus(tx, batchId) {
  const files = await tx.purchaseImportFile.findMany({
    where: { batchId },
    select: { status: true },
  });
  if (!files || files.length === 0) return null;

  const statuses = files.map((f) => f.status);
  let batchStatus = 'UPLOADED';
  if (statuses.every((s) => s === 'CANCELLED')) {
    batchStatus = 'CANCELLED';
  } else if (statuses.every((s) => s === 'FAILED')) {
    batchStatus = 'FAILED';
  } else if (statuses.every((s) => s === 'COMPLETED' || s === 'CANCELLED')) {
    batchStatus = 'COMPLETED';
  } else if (statuses.some((s) => s === 'PROCESSING' || s === 'QUEUED')) {
    batchStatus = 'PROCESSING';
  } else if (statuses.some((s) => s === 'PARTIALLY_APPROVED' || s === 'COMPLETED')) {
    batchStatus = 'PARTIALLY_APPROVED';
  } else if (statuses.every((s) => s === 'READY_FOR_REVIEW' || s === 'NEEDS_MAPPING' || s === 'FAILED' || s === 'CANCELLED')) {
    batchStatus = statuses.some((s) => s === 'NEEDS_MAPPING') ? 'NEEDS_MAPPING' : 'READY_FOR_REVIEW';
  }

  return tx.purchaseImportBatch.update({
    where: { id: batchId },
    data: { status: batchStatus, version: { increment: 1 } },
  });
}

function extractRawAndMappedForRow(cells, detection, { fileVendorId, template, explicitDefaultVendorId, explicitDefaultDate }) {
  const rawData = {};
  for (const col of detection.detectedColumns) {
    const val = cells[col.colIndex];
    rawData[col.headerText] = sanitizeFormulaCellText(val);
  }

  const getMappedCell = (fieldKey) => {
    const colIdx = detection.columnMapping[fieldKey];
    if (colIdx === undefined || colIdx === null) return undefined;
    return cells[colIdx];
  };

  const rawDate = unwrapCellValue(getMappedCell('date'));
  const rawVendor = unwrapCellValue(getMappedCell('vendorName'));
  const rawBill = unwrapCellValue(getMappedCell('billNumber'));

  const mappedInput = {
    vendorId: fileVendorId || explicitDefaultVendorId || (template?.vendorSource === 'FILE_VENDOR' ? template?.vendorId : null) || null,
    vendorNameRaw: rawVendor !== undefined && rawVendor !== null && String(rawVendor).trim() !== ''
      ? sanitizeFormulaCellText(rawVendor)
      : detection.headerBlock.vendorName || null,
    purchaseDateRaw: rawDate !== undefined && rawDate !== null && String(rawDate).trim() !== ''
      ? rawDate
      : detection.headerBlock.dateRaw || explicitDefaultDate || null,
    billNumber: rawBill !== undefined && rawBill !== null && String(rawBill).trim() !== ''
      ? sanitizeFormulaCellText(rawBill)
      : detection.headerBlock.billNumber || null,
    productNameRaw: sanitizeFormulaCellText(getMappedCell('productName')),
    categoryRaw: sanitizeFormulaCellText(getMappedCell('category')) || null,
    quantityRaw: unwrapCellValue(getMappedCell('quantity')),
    unitRaw: unwrapCellValue(getMappedCell('unit')),
    unit: template?.defaultUnit || null,
    weightRaw: unwrapCellValue(getMappedCell('weight')),
    rateRaw: unwrapCellValue(getMappedCell('rate')),
    rateUnitRaw: unwrapCellValue(getMappedCell('rateUnit')),
    rateUnit: template?.rateUnitDefault || detection.inferredRateUnit || null,
    sheetAmountRaw: unwrapCellValue(getMappedCell('amount')),
    loadingRaw: unwrapCellValue(getMappedCell('loading')),
    transportationRaw: unwrapCellValue(getMappedCell('transportation')),
    labourRaw: unwrapCellValue(getMappedCell('labour')),
    commissionRaw: unwrapCellValue(getMappedCell('commission')),
    otherExpensesRaw: unwrapCellValue(getMappedCell('otherExpenses')),
    sheetNetAmountRaw: unwrapCellValue(getMappedCell('netAmount')),
    remarks: sanitizeFormulaCellText(getMappedCell('remarks')) || null,
  };

  return { rawData, mappedInput };
}

async function processPurchaseImportFileJob(job = {}, { touchHeartbeat } = {}) {
  const payload = job.payload || job || {};
  const {
    fileId,
    explicitMapping = null,
    templateIdOverride = null,
    groupingMode = null,
    defaultDate = null,
  } = payload;
  if (!fileId) {
    throw new Error('Job payload missing fileId');
  }

  const fileRec = await prisma.purchaseImportFile.findUnique({
    where: { id: fileId },
    include: { batch: true },
  });
  if (!fileRec) return { skipped: true, reason: 'FILE_NOT_FOUND' };
  if (fileRec.status === 'CANCELLED' || fileRec.status === 'COMPLETED') {
    return { skipped: true, reason: `FILE_${fileRec.status}` };
  }

  const priorUploadOptions = fileRec.detectedHeaderInfo?.uploadOptions || {};
  const effectiveDefaultDate = explicitMapping?.defaultDate || defaultDate || priorUploadOptions.defaultDate || null;
  const effectiveGroupingOverride = groupingMode || explicitMapping?.groupingMode || priorUploadOptions.groupingMode || null;

  await prisma.purchaseImportFile.update({
    where: { id: fileId },
    data: {
      status: 'PROCESSING',
      startedAt: fileRec.startedAt || new Date(),
      failureCode: null,
      failureMessage: null,
      progressPercent: 5,
      version: { increment: 1 },
    },
  });
  await syncBatchStatus(prisma, fileRec.batchId);

  const settings = await getImportSettings(prisma);
  const driver = getStorageDriver();
  let workingBuffer = await driver.readBuffer(fileRec.storageKey, fileRec.mimeDetected);
  let effectiveFormat = fileRec.format;

  if (effectiveFormat === 'XLS') {
    workingBuffer = await convertXlsBufferToXlsx(workingBuffer, settings.import);
    effectiveFormat = 'XLSX';
  }

  if (touchHeartbeat) await touchHeartbeat();

  const physicalRowBudget = Number(settings.import.maxRowsPerFile || 5000) + 50;
  const workbookMeta = effectiveFormat === 'CSV'
    ? await readCsvSpreadsheet(workingBuffer, {
        maxRowsPerFile: physicalRowBudget,
        maxColumnsPerSheet: settings.import.maxColumnsPerSheet || 60,
      })
    : await readXlsxWorkbookStreaming(workingBuffer, {
        maxSheetsPerFile: settings.import.maxSheetsPerFile || 10,
        maxRowsPerFile: physicalRowBudget,
        maxColumnsPerSheet: settings.import.maxColumnsPerSheet || 60,
      });

  const worksheets = workbookMeta.worksheets || [];
  if (effectiveFormat === 'XLSX' && workingBuffer.length < 512 * 1024 && worksheets.length > 0) {
    try {
      const xlsxMeta = extractXlsxArchiveMetadata(workingBuffer, {
        maxSheets: settings.import.maxSheetsPerFile || 10,
      });
      worksheets.forEach((ws, idx) => {
        const sheetRels = xlsxMeta.workbookRels.filter((r) => String(r.Target || '').includes('worksheets/'));
        const rel = sheetRels[idx];
        const key = rel ? String(rel.Target || '').replace(/^\/?xl\//i, '').replace(/^\//, '') : null;
        const hiddenSet = (key && xlsxMeta.hiddenRowsBySheetKey.get(key)) || null;
        if (hiddenSet && hiddenSet.size > 0) {
          for (const r of ws.rows) {
            if (hiddenSet.has(r.rowNumber)) r.isHidden = true;
          }
        }
      });
    } catch {
      // fallback silently if metadata pass fails
    }
  }
  const nonEmptySheets = worksheets.filter((s) =>
    s.rows.some((r) => !r.isHidden && !isBlankRow(r.cells))
  );

  const [synonyms, templates] = await Promise.all([
    prisma.importFieldSynonym.findMany(),
    prisma.importMappingTemplate.findMany({
      where: { isActive: true },
      orderBy: [{ usageCount: 'desc' }, { updatedAt: 'desc' }],
    }),
  ]);

  const activeTemplateId = templateIdOverride || fileRec.templateId || null;
  const preferredTemplate = activeTemplateId
    ? templates.find((t) => t.id === activeTemplateId) || null
    : fileRec.vendorId
      ? templates.find((t) => t.vendorId === fileRec.vendorId) || null
      : null;

  if (nonEmptySheets.length === 0) {
    await prisma.$transaction(async (tx) => {
      await tx.purchaseImportFile.update({
        where: { id: fileId },
        data: {
          sheetCount: worksheets.length,
          detectedHeaderInfo: { sheets: [], reason: 'EMPTY_FILE' },
          status: 'NEEDS_MAPPING',
          failureCode: 'EMPTY_FILE',
          failureMessage: 'Uploaded file contains no readable data rows.',
          progressPercent: 100,
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.IMPORT_NEEDS_MAPPING,
        entityType: 'purchase_import_file',
        entityId: fileId,
        payload: { fileId, batchId: fileRec.batchId, originalName: fileRec.originalName, reason: 'EMPTY_FILE' },
      });
      await syncBatchStatus(tx, fileRec.batchId);
    });
    return { status: 'NEEDS_MAPPING', reason: 'EMPTY_FILE' };
  }

  const sheetDetections = nonEmptySheets.map((sheet) => {
    let sheetExplicit = null;
    if (explicitMapping) {
      sheetExplicit = explicitMapping.sheets?.[sheet.sheetName] || explicitMapping;
    }
    let candidateTpl = preferredTemplate;
    if (candidateTpl?.sheetNamePattern) {
      try {
        const re = new RegExp(candidateTpl.sheetNamePattern, 'i');
        if (!re.test(sheet.sheetName)) candidateTpl = null;
      } catch {
        // ignore invalid regex
      }
    }
    const detection = detectHeaderAndMapping(sheet.rows, {
      synonyms,
      minHeaderScore: settings.import.minHeaderScore || 3,
      headerBlockLabels: settings.import.headerBlockLabels,
      template: candidateTpl,
      fileVendorId: fileRec.vendorId,
      defaultDate: effectiveDefaultDate,
      explicitMapping: sheetExplicit,
    });
    return { sheet, detection };
  });

  // Ignore non-data helper tabs (e.g. "Instructions", "Guide", "Readme") when at least one non-helper sheet exists
  const nonDocSheets = sheetDetections.filter(
    (sd) => !DOC_SHEET_NAME_REGEX.test(String(sd.sheet.sheetName || '').trim())
  );
  const activeSheetDetections = nonDocSheets.length > 0 ? nonDocSheets : sheetDetections;

  const sheetsNeedingMapping = activeSheetDetections.filter((sd) => sd.detection.needsMapping);
  const detectedHeaderInfo = {
    uploadOptions: {
      ...(effectiveDefaultDate ? { defaultDate: effectiveDefaultDate } : {}),
      ...(effectiveGroupingOverride ? { groupingMode: effectiveGroupingOverride } : {}),
    },
    sheets: activeSheetDetections.map(({ sheet, detection }) => ({
      sheetName: sheet.sheetName,
      date1904: Boolean(workbookMeta.date1904),
      rowCount: sheet.rows.length,
      headerRow: detection.headerRowIndex + 1,
      headerEndRow: detection.headerEndRowIndex + 1,
      headerScore: detection.headerScore,
      needsMapping: detection.needsMapping,
      missingFields: detection.missingFields,
      templateMismatch: detection.templateMismatch,
      usedTemplateId: detection.usedTemplateId,
      headerBlock: detection.headerBlock,
      columnMapping: detection.columnMapping,
      detectedColumns: detection.detectedColumns,
    })),
  };

  if (sheetsNeedingMapping.length > 0 && !explicitMapping) {
    await prisma.$transaction(async (tx) => {
      await tx.purchaseImportFile.update({
        where: { id: fileId },
        data: {
          sheetCount: worksheets.length,
          detectedHeaderInfo,
          status: 'NEEDS_MAPPING',
          progressPercent: 100,
          finishedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.IMPORT_NEEDS_MAPPING,
        entityType: 'purchase_import_file',
        entityId: fileId,
        payload: {
          fileId,
          batchId: fileRec.batchId,
          originalName: fileRec.originalName,
          sheets: sheetsNeedingMapping.map((s) => ({
            sheetName: s.sheet.name,
            missingFields: s.detection.missingFields,
          })),
        },
      });
      await syncBatchStatus(tx, fileRec.batchId);
    });
    return { status: 'NEEDS_MAPPING' };
  }

  // Extract raw data and run row-level validation with preloaded matcher & lookup caches
  const matcherCtx = await loadMatcherContext(prisma);
  const fyDateCache = new Map();
  const rateMedianMap = await loadHistoricalProductRates(
    prisma,
    matcherCtx.activeProducts.map((p) => p.id)
  );
  const preloadedDupIndex = await preloadDuplicatePurchaseIndex(
    prisma,
    matcherCtx.activeVendors.map((v) => v.id)
  );

  // Preserve already-IMPORTED groupKeys so reprocessing never duplicates committed vouchers
  const existingImportedGroups = await prisma.purchaseImportGroup.findMany({
    where: { fileId, status: 'IMPORTED' },
    select: { id: true, groupKey: true, rows: { select: { id: true } } },
  });
  const importedGroupKeySet = new Set(existingImportedGroups.map((g) => g.groupKey));

  const effectiveGroupingMode = effectiveGroupingOverride
    || preferredTemplate?.groupingMode
    || 'BY_VENDOR_DATE';

  const stagedSkippedRows = [];
  const rowDrafts = [];
  const explicitDefaultVendorId = explicitMapping?.defaultVendorId || null;
  const explicitDefaultDate = effectiveDefaultDate;

  for (const { sheet, detection } of activeSheetDetections) {
    const dataRows = sheet.rows.slice(detection.dataStartRowIndex);
    // Trim trailing completely blank rows so spreadsheets with empty trailing styling don't inflate counts
    let lastNonEmptyIdx = dataRows.length - 1;
    while (lastNonEmptyIdx >= 0 && isBlankRow(dataRows[lastNonEmptyIdx].cells)) {
      lastNonEmptyIdx -= 1;
    }
    const activeSlice = dataRows.slice(0, lastNonEmptyIdx + 1);

    for (let idx = 0; idx < activeSlice.length; idx += 1) {
      const r = activeSlice[idx];
      if (idx > 0 && idx % 500 === 0 && touchHeartbeat) {
        await touchHeartbeat();
      }
      const overriddenCells = explicitMapping?.rowOverrides?.[sheet.sheetName]?.[String(r.rowNumber)];
      const effectiveCells = Array.isArray(overriddenCells) ? overriddenCells : r.cells;

      if (r.isHidden) {
        stagedSkippedRows.push({
          id: crypto.randomUUID(),
          fileId,
          sheetName: sheet.sheetName,
          rowNumber: r.rowNumber,
          rawData: {},
          mappedData: { skippedReason: 'HIDDEN_ROW' },
          status: 'SKIPPED_BLANK',
          issues: [],
        });
        continue;
      }
      if (isBlankRow(effectiveCells)) {
        stagedSkippedRows.push({
          id: crypto.randomUUID(),
          fileId,
          sheetName: sheet.sheetName,
          rowNumber: r.rowNumber,
          rawData: {},
          mappedData: { skippedReason: 'BLANK_ROW' },
          status: 'SKIPPED_BLANK',
          issues: [],
        });
        continue;
      }
      if (isSummaryRow(effectiveCells, detection.columnMapping)) {
        stagedSkippedRows.push({
          id: crypto.randomUUID(),
          fileId,
          sheetName: sheet.sheetName,
          rowNumber: r.rowNumber,
          rawData: extractRawAndMappedForRow(r.cells, detection, {
            fileVendorId: fileRec.vendorId,
            template: preferredTemplate,
            explicitDefaultVendorId,
            explicitDefaultDate,
          }).rawData,
          mappedData: { skippedReason: 'SUMMARY_ROW' },
          status: 'SKIPPED_SUMMARY',
          issues: [],
        });
        continue;
      }

      const { rawData } = extractRawAndMappedForRow(r.cells, detection, {
        fileVendorId: fileRec.vendorId,
        template: preferredTemplate,
        explicitDefaultVendorId,
        explicitDefaultDate,
      });
      const { mappedInput } = extractRawAndMappedForRow(effectiveCells, detection, {
        fileVendorId: fileRec.vendorId,
        template: preferredTemplate,
        explicitDefaultVendorId,
        explicitDefaultDate,
      });

      const autoProd = await ensureProductForImportRow(prisma, mappedInput, {
        matcherCtx,
        actorUserId: fileRec.uploadedById || null,
        fileId,
      });
      if (autoProd.created && autoProd.product) {
        mappedInput.productId = autoProd.product.id;
      }

      const validated = await validateStagedRowData(prisma, mappedInput, {
        matcherCtx,
        settings,
        fileVendorId: fileRec.vendorId,
        template: preferredTemplate,
        date1904: Boolean(workbookMeta.date1904),
        inferredRateUnit: detection.inferredRateUnit,
        fyDateCache,
        rateMedianMap,
      });

      const groupKey = buildGroupKey(validated.mapped, {
        groupingRule: effectiveGroupingMode,
        sheetName: sheet.sheetName,
        rowNumber: r.rowNumber,
      });

      if (importedGroupKeySet.has(groupKey)) {
        continue;
      }

      rowDrafts.push({
        id: crypto.randomUUID(),
        fileId,
        sheetName: sheet.sheetName,
        rowNumber: r.rowNumber,
        rawData,
        mappedData: validated.mapped,
        status: validated.rowStatus,
        issues: validated.issues,
        groupKey,
      });
    }
  }

    // Enforce maxRowsPerFile on actual staged data rows
    const maxDataRows = Number(settings.import.maxRowsPerFile || 5000);
    if (rowDrafts.length > maxDataRows) {
      const err = new Error(`File contains ${rowDrafts.length} data rows, exceeding maxRowsPerFile (${maxDataRows})`);
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    // Assemble groups in order
    const groupsMap = new Map();
    for (const row of rowDrafts) {
      const key = `${row.sheetName}::${row.groupKey}`;
      let bucket = groupsMap.get(key);
      if (!bucket) {
        bucket = { sheetName: row.sheetName, groupKey: row.groupKey, rows: [] };
        groupsMap.set(key, bucket);
      }
      bucket.rows.push(row);
    }

  const inFileSeenKeys = new Set();
  const groupCreateRows = [];
  const rowCreateRows = [...stagedSkippedRows];

  let totalRows = 0;
  let validRows = 0;
  let warningRows = 0;
  let errorRows = 0;
  let duplicateRows = 0;
  const importedRows = existingImportedGroups.reduce((s, g) => s + (g.rows?.length || 0), 0);

  for (const bucket of groupsMap.values()) {
    const evalRes = await evaluateGroup(prisma, bucket.rows, {
      settings,
      inFileSeenKeys,
      preloadedDupIndex,
    });
    const groupId = crypto.randomUUID();
    const errCnt = evalRes.groupIssues.filter((i) => i.severity === 'ERROR').length;
    const warnCnt = evalRes.groupIssues.filter((i) => i.severity === 'WARNING').length;

    groupCreateRows.push({
      id: groupId,
      fileId,
      sheetName: bucket.sheetName,
      groupKey: bucket.groupKey,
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
      errorCount: errCnt,
      warningCount: warnCnt,
    });

    for (const r of bucket.rows) {
      totalRows += 1;
      if (r.status === 'VALID') validRows += 1;
      else if (r.status === 'WARNING') warningRows += 1;
      else if (r.status === 'ERROR') errorRows += 1;

      const hasDup = (r.issues || []).some((i) => i.code === 'DUPLICATE_IN_FILE' || i.code === 'DUPLICATE_EXISTING')
        || evalRes.duplicateDetected;
      if (hasDup) duplicateRows += 1;

      rowCreateRows.push({
        id: r.id,
        groupId,
        fileId,
        sheetName: r.sheetName,
        rowNumber: r.rowNumber,
        rawData: r.rawData,
        mappedData: r.mappedData,
        status: r.status,
        issues: r.issues,
      });
    }
  }

  totalRows += importedRows;
  const usedTemplateId = activeSheetDetections.find((sd) => sd.detection.usedTemplateId)?.detection.usedTemplateId || fileRec.templateId || null;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT "id" FROM "purchase_import_files" WHERE "id" = ${fileId}::uuid FOR UPDATE
    `;
    // Delete only non-IMPORTED groups and ungrouped/skipped rows before inserting fresh staged rows
    await tx.purchaseImportRow.deleteMany({
      where: {
        fileId,
        OR: [{ groupId: null }, { group: { status: { not: 'IMPORTED' } } }],
      },
    });
    await tx.purchaseImportGroup.deleteMany({
      where: { fileId, status: { not: 'IMPORTED' } },
    });

    // Chunk inserts to avoid packet limits on 5,000+ rows
    for (let i = 0; i < groupCreateRows.length; i += 500) {
      await tx.purchaseImportGroup.createMany({
        data: groupCreateRows.slice(i, i + 500),
      });
    }
    for (let i = 0; i < rowCreateRows.length; i += 500) {
      await tx.purchaseImportRow.createMany({
        data: rowCreateRows.slice(i, i + 500),
      });
    }

    const nextFileStatus = groupCreateRows.length === 0 && importedRows > 0
      ? 'COMPLETED'
      : existingImportedGroups.length > 0 && groupCreateRows.length > 0
        ? 'PARTIALLY_APPROVED'
        : 'READY_FOR_REVIEW';

    await tx.purchaseImportFile.update({
      where: { id: fileId },
      data: {
        sheetCount: activeSheetDetections.length,
        templateId: usedTemplateId,
        detectedHeaderInfo,
        status: nextFileStatus,
        progressPercent: 100,
        totalRows,
        validRows,
        warningRows,
        errorRows,
        duplicateRows,
        importedRows,
        finishedAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (usedTemplateId) {
      await tx.importMappingTemplate.update({
        where: { id: usedTemplateId },
        data: { usageCount: { increment: 1 }, lastUsedAt: new Date() },
      }).catch(() => {});
    }

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.IMPORT_PROCESSING_COMPLETED,
      entityType: 'purchase_import_file',
      entityId: fileId,
      payload: {
        fileId,
        batchId: fileRec.batchId,
        originalName: fileRec.originalName,
        totalRows,
        validRows,
        warningRows,
        errorRows,
        duplicateRows,
      },
    });

    if (duplicateRows > 0) {
      await emitDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.IMPORT_DUPLICATE_DETECTED,
        entityType: 'purchase_import_file',
        entityId: fileId,
        payload: {
          fileId,
          batchId: fileRec.batchId,
          originalName: fileRec.originalName,
          duplicateRows,
        },
      });
    }

    await syncBatchStatus(tx, fileRec.batchId);
  }, WORKER_TX_OPTS);

  return {
    status: 'READY_FOR_REVIEW',
    totalRows,
    validRows,
    warningRows,
    errorRows,
    duplicateRows,
  };
}

async function onImportJobFailed(job, err) {
  const fileId = job?.payload?.fileId;
  if (!fileId) return;
  const code = err.code || 'PROCESSING_FAILED';
  const msg = err.message || 'Background import processing failed';
  await prisma.$transaction(async (tx) => {
    const file = await tx.purchaseImportFile.update({
      where: { id: fileId },
      data: {
        status: 'FAILED',
        failureCode: String(code).slice(0, 60),
        failureMessage: msg,
        progressPercent: 100,
        finishedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.IMPORT_PROCESSING_FAILED,
      entityType: 'purchase_import_file',
      entityId: fileId,
      payload: { fileId, batchId: file.batchId, failureCode: code, failureMessage: msg },
    });
    await syncBatchStatus(tx, file.batchId);
  }).catch(() => {});
}

function registerPurchaseImportWorkerHandlers() {
  registerJobHandler(IMPORT_JOB_TYPE, processPurchaseImportFileJob, onImportJobFailed);
}

// Auto-register when module is required
registerPurchaseImportWorkerHandlers();

module.exports = {
  IMPORT_JOB_TYPE,
  syncBatchStatus,
  processPurchaseImportFileJob,
  registerPurchaseImportWorkerHandlers,
};
