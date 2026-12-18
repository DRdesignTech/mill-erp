const path = require('path');
const { prisma, nextVoucherNumber } = require('../../lib/prisma');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { sha256Hex } = require('../../utils/crypto');
const { sanitizeOriginalName } = require('../../utils/filenames');
const { parseCalendarDate, formatCalendarDate } = require('../../utils/dates');
const { Decimal, toDecimal, formatMoney } = require('../../utils/money');
const { parsePagination } = require('../../utils/pagination');
const { logActivity } = require('../activity.service');
const { emitDomainEvent, DOMAIN_EVENT_TYPES } = require('../domainEvent.service');
const { enqueueJob } = require('../jobs/jobQueueService');
const { inspectUploadedSpreadsheet } = require('../imports/spreadsheetSafety');
const { readRawSpreadsheetRows, parseRowsFromGrid, computeRowHash } = require('./bankStatementParser');
const { extractBankReferences } = require('./bankReferenceExtractor');

const PARSE_BANK_STATEMENT_JOB = 'PARSE_BANK_STATEMENT';
const TX_OPTS = { maxWait: 10000, timeout: 60000 };

// In-memory short-lived PDF password store keyed by statementId (cleared immediately once processed, NEVER persisted or logged)
const volatilePdfPasswords = new Map();

async function getBankSettings(txOrPrisma = prisma) {
  const row = await txOrPrisma.appSetting.findUnique({ where: { key: 'bank' } });
  return { ...DEFAULT_SETTINGS.bank, ...(row?.value || {}) };
}

function maskBankAccount(cba) {
  if (!cba) return null;
  return {
    id: cba.id,
    label: cba.label,
    bankName: cba.bankName,
    branch: cba.branch || null,
    accountNumberMasked: `****${cba.accountLast4}`,
    accountLast4: cba.accountLast4,
    ifsc: cba.ifsc,
    accountType: cba.accountType,
  };
}

function serializeStatement(s) {
  if (!s) return null;
  return {
    id: s.id,
    statementNumber: s.statementNumber,
    companyBankAccountId: s.companyBankAccountId,
    companyBankAccount: maskBankAccount(s.companyBankAccount),
    originalName: s.originalName,
    format: s.format,
    sizeBytes: s.sizeBytes,
    periodFrom: s.periodFrom ? formatCalendarDate(s.periodFrom) : null,
    periodTo: s.periodTo ? formatCalendarDate(s.periodTo) : null,
    openingBalance: s.openingBalance !== null && s.openingBalance !== undefined ? formatMoney(s.openingBalance) : null,
    closingBalance: s.closingBalance !== null && s.closingBalance !== undefined ? formatMoney(s.closingBalance) : null,
    status: s.status,
    failureCode: s.failureCode || null,
    failureMessage: s.failureMessage || null,
    totalRows: s.totalRows,
    matchedRows: s.matchedRows,
    unmatchedRows: s.unmatchedRows,
    ignoredRows: s.ignoredRows,
    duplicateRows: s.duplicateRows,
    headerInfo: s.headerInfo || null,
    balanceCheckPassed: s.balanceCheckPassed,
    balanceCheckMessage: s.balanceCheckMessage || null,
    templateId: s.templateId || null,
    uploadedById: s.uploadedById || null,
    uploadedBy: s.uploadedBy || null,
    committedById: s.committedById || null,
    committedAt: s.committedAt || null,
    discardedById: s.discardedById || null,
    discardedAt: s.discardedAt || null,
    discardReason: s.discardReason || null,
    version: s.version,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function serializeStatementRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    statementId: r.statementId,
    rowNumber: r.rowNumber,
    txnDate: formatCalendarDate(r.txnDate),
    valueDate: r.valueDate ? formatCalendarDate(r.valueDate) : null,
    description: r.description,
    rawReference: r.rawReference || null,
    debit: formatMoney(r.debit),
    credit: formatMoney(r.credit),
    runningBalance: r.runningBalance !== null && r.runningBalance !== undefined ? formatMoney(r.runningBalance) : null,
    amount: formatMoney(r.amount),
    direction: r.direction,
    extractedRefs: r.extractedRefs,
    rowHash: r.rowHash,
    isDuplicateRow: r.isDuplicateRow,
    duplicateOfRowId: r.duplicateOfRowId || null,
    matchStatus: r.matchStatus,
    ignoreReason: r.ignoreReason || null,
    suggestedPartyId: r.suggestedPartyId || null,
    suggestedParty: r.suggestedParty || null,
    suggestionNote: r.suggestionNote || null,
    rawData: r.rawData,
    ...(Array.isArray(r.edits) ? { edits: r.edits } : {}),
  };
}

async function recalculateStatementCounts(tx, statementId) {
  const counts = await tx.bankStatementRow.groupBy({
    by: ['matchStatus'],
    where: { statementId },
    _count: { _all: true },
  });
  const countMap = new Map(counts.map((c) => [c.matchStatus, c._count._all]));
  const matched = countMap.get('MATCHED') || 0;
  const ignored = countMap.get('IGNORED') || 0;
  const unmatched = (countMap.get('UNMATCHED') || 0) + (countMap.get('SUGGESTED') || 0) + (countMap.get('VOUCHER_CREATED') || 0);
  const total = matched + ignored + unmatched;

  return tx.bankStatement.update({
    where: { id: statementId },
    data: {
      totalRows: total,
      matchedRows: matched,
      unmatchedRows: unmatched,
      ignoredRows: ignored,
      version: { increment: 1 },
    },
  });
}

async function inspectBankFile({ buffer, originalName, bankCfg }) {
  const ext = path.extname(originalName || '').replace(/^\./, '').toLowerCase();
  if (ext === 'pdf') {
    if (!bankCfg.pdfEnabled) {
      throw new AppError(
        'VALIDATION_ERROR',
        'PDF bank statement import is currently disabled in settings (bank.pdfEnabled=false)',
        [{ field: 'file', message: 'PDF import is disabled' }]
      );
    }
    const header = buffer.subarray(0, 5).toString('latin1');
    if (header !== '%PDF-') {
      throw new AppError('VALIDATION_ERROR', `File "${originalName}" is not a valid PDF document`, [
        { field: 'file', message: 'Invalid %PDF magic bytes' },
      ]);
    }
    return { format: 'PDF', mimeDetected: 'application/pdf' };
  }

  return inspectUploadedSpreadsheet(buffer, originalName, {});
}

/**
 * Upload a bank statement (XLSX, XLS, CSV, or PDF when enabled) and queue parsing.
 */
async function uploadBankStatement(
  { file, companyBankAccountId, templateId = null, pdfPassword = null },
  { actorUserId, ip = null, requestId = null }
) {
  if (!file || !file.buffer || file.size === 0) {
    throw new AppError('VALIDATION_ERROR', 'Statement file is required', [
      { field: 'file', message: 'Uploaded file is empty or missing' },
    ]);
  }

  const bankCfg = await getBankSettings();
  const safeName = sanitizeOriginalName(file.originalname || 'statement');
  const inspection = await inspectBankFile({
    buffer: file.buffer,
    originalName: safeName,
    bankCfg,
  });

  const sha256 = sha256Hex(file.buffer);
  const cba = await prisma.companyBankAccount.findUnique({ where: { id: companyBankAccountId } });
  if (!cba || !cba.isActive) {
    throw new AppError('VALIDATION_ERROR', 'Active company bank account not found', [
      { field: 'companyBankAccountId', message: 'Valid active company bank account is required' },
    ]);
  }

  if (templateId) {
    const tpl = await prisma.bankStatementTemplate.findUnique({ where: { id: templateId } });
    if (!tpl || !tpl.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Bank statement template not found or inactive', [
        { field: 'templateId', message: 'Invalid templateId' },
      ]);
    }
  }

  const existingDup = await prisma.bankStatement.findFirst({
    where: {
      companyBankAccountId,
      sha256,
      status: { not: 'DISCARDED' },
    },
    select: { id: true, statementNumber: true, createdAt: true },
  });
  if (existingDup) {
    throw new AppError(
      'DUPLICATE_FILE',
      `This exact statement file was already uploaded (${existingDup.statementNumber}) for this bank account`,
      null,
      null,
      { existingStatementId: existingDup.id, statementNumber: existingDup.statementNumber }
    );
  }

  const storage = getStorageDriver();
  const storedMeta = await storage.save({
    buffer: file.buffer,
    ext: inspection.format.toLowerCase(),
    mimeType: inspection.mimeDetected,
  });

  const created = await prisma.$transaction(async (tx) => {
    const statementNumber = await nextVoucherNumber(tx, 'BST', new Date(), 4);
    const att = await tx.attachment.create({
      data: {
        ownerType: 'bank_statement',
        ownerId: statementNumber,
        kind: 'bank_statement',
        originalName: safeName,
        storedKey: storedMeta.storedKey,
        url: storedMeta.url || null,
        mimeType: inspection.mimeDetected,
        sizeBytes: file.size,
        checksum: sha256,
        uploadedById: actorUserId,
      },
    });

    const stmt = await tx.bankStatement.create({
      data: {
        statementNumber,
        companyBankAccountId,
        originalName: safeName,
        storageKey: storedMeta.storedKey,
        attachmentId: att.id,
        sizeBytes: file.size,
        sha256,
        format: inspection.format,
        mimeDetected: inspection.mimeDetected,
        status: 'QUEUED',
        templateId: templateId || null,
        uploadedById: actorUserId,
      },
      include: {
        companyBankAccount: true,
        uploadedBy: { select: { id: true, userCode: true, name: true } },
      },
    });

    await enqueueJob(tx, {
      type: PARSE_BANK_STATEMENT_JOB,
      payload: { statementId: stmt.id },
      maxAttempts: 3,
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_STATEMENT_UPLOADED',
      entityType: 'bank_statement',
      entityId: stmt.id,
      after: {
        statementNumber: stmt.statementNumber,
        companyBankAccountId,
        format: stmt.format,
        sizeBytes: stmt.sizeBytes,
        sha256: stmt.sha256,
      },
      ip,
      requestId,
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.BANK_STATEMENT_UPLOADED,
      entityType: 'BANK_STATEMENT',
      entityId: stmt.id,
      payload: {
        statementId: stmt.id,
        statementNumber: stmt.statementNumber,
        companyBankAccountId,
        format: stmt.format,
      },
    });

    return stmt;
  }, TX_OPTS);

  if (pdfPassword) {
    // Store in volatile memory only during parse; deleted right after parse (never persisted or logged)
    volatilePdfPasswords.set(created.id, String(pdfPassword));
  }

  return serializeStatement(created);
}

// Pluggable PDF extractor registry populated in Part B2
let pdfExtractorFn = null;
function registerPdfStatementExtractor(fn) {
  pdfExtractorFn = fn;
}

/**
 * Worker / sync processor: parses statement bytes into bank_statement_rows and validates balances & continuity.
 */
async function processBankStatementParse(statementId, { customTemplate = null, pdfPassword = null } = {}) {
  const stmt = await prisma.bankStatement.findUnique({
    where: { id: statementId },
    include: { template: true, companyBankAccount: true },
  });
  if (!stmt) {
    throw new AppError('NOT_FOUND', 'Bank statement not found');
  }
  if (stmt.status === 'COMMITTED' || stmt.status === 'DISCARDED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot parse statement in status ${stmt.status}`);
  }

  const effectivePassword = pdfPassword || volatilePdfPasswords.get(statementId) || null;
  volatilePdfPasswords.delete(statementId);

  const bankCfg = await getBankSettings();
  const storage = getStorageDriver();
  const buffer = await storage.readBuffer(stmt.storageKey);

  await prisma.bankStatement.update({
    where: { id: statementId },
    data: { status: 'PROCESSING', failureCode: null, failureMessage: null },
  });

  let parsedResult;
  try {
    const explicitTemplate = customTemplate || stmt.template || null;

    if (stmt.format === 'PDF') {
      if (!pdfExtractorFn) {
        throw new AppError('VALIDATION_ERROR', 'PDF parser is not registered');
      }
      parsedResult = await pdfExtractorFn(buffer, {
        companyBankAccountId: stmt.companyBankAccountId,
        bankName: stmt.companyBankAccount?.bankName || '',
        password: effectivePassword,
      });
    } else {
      const raw = await readRawSpreadsheetRows(buffer, stmt.format);
      parsedResult = parseRowsFromGrid(raw.rows, {
        date1904: raw.date1904,
        companyBankAccountId: stmt.companyBankAccountId,
        template: explicitTemplate,
        dateFormatHint: explicitTemplate?.dateFormat || 'DMY',
      });

      // Fallback to latest saved account template ONLY if no explicit template was supplied and auto-detection needed mapping
      if (parsedResult.needsMapping && !explicitTemplate) {
        const savedTpl = await prisma.bankStatementTemplate.findFirst({
          where: { companyBankAccountId: stmt.companyBankAccountId, isActive: true },
          orderBy: { updatedAt: 'desc' },
        });
        if (savedTpl) {
          parsedResult = parseRowsFromGrid(raw.rows, {
            date1904: raw.date1904,
            companyBankAccountId: stmt.companyBankAccountId,
            template: savedTpl,
            dateFormatHint: savedTpl.dateFormat || 'DMY',
          });
        }
      }
    }
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PARSE_FAILED';
    const message = err?.message || 'Failed to parse bank statement';
    const updated = await prisma.bankStatement.update({
      where: { id: statementId },
      data: {
        status: 'FAILED',
        failureCode: code,
        failureMessage: message,
        version: { increment: 1 },
      },
      include: { companyBankAccount: true },
    });
    await emitDomainEvent(prisma, {
      type: DOMAIN_EVENT_TYPES.BANK_STATEMENT_FAILED,
      entityType: 'BANK_STATEMENT',
      entityId: statementId,
      payload: { statementId, statementNumber: stmt.statementNumber, failureCode: code },
    });
    if (err instanceof AppError) throw err;
    return serializeStatement(updated);
  }

  if (parsedResult.needsMapping) {
    const updated = await prisma.bankStatement.update({
      where: { id: statementId },
      data: {
        status: 'NEEDS_MAPPING',
        headerInfo: parsedResult.headerInfo,
        version: { increment: 1 },
      },
      include: { companyBankAccount: true },
    });
    await emitDomainEvent(prisma, {
      type: DOMAIN_EVENT_TYPES.BANK_STATEMENT_NEEDS_MAPPING,
      entityType: 'BANK_STATEMENT',
      entityId: statementId,
      payload: { statementId, statementNumber: stmt.statementNumber },
    });
    return serializeStatement(updated);
  }

  const maxRows = Number(bankCfg.maxStatementRows || 20000);
  if (parsedResult.rows.length > maxRows) {
    await prisma.bankStatement.update({
      where: { id: statementId },
      data: {
        status: 'FAILED',
        failureCode: 'MAX_ROWS_EXCEEDED',
        failureMessage: `Parsed row count (${parsedResult.rows.length}) exceeds limit (${maxRows})`,
        version: { increment: 1 },
      },
    });
    throw new AppError('VALIDATION_ERROR', `Statement rows exceed limit (${maxRows})`);
  }

  const finalStmt = await prisma.$transaction(async (tx) => {
    // Check prior statement continuity (STATEMENT_GAP / opening mismatch)
    const priorStmt = await tx.bankStatement.findFirst({
      where: {
        companyBankAccountId: stmt.companyBankAccountId,
        id: { not: statementId },
        status: { in: ['READY_FOR_MATCHING', 'MATCHING_IN_PROGRESS', 'COMMITTED'] },
        periodTo: { not: null },
      },
      orderBy: [{ periodTo: 'desc' }, { createdAt: 'desc' }],
    });

    const checkMessages = [];
    let balanceCheckPassed = parsedResult.balanceCheck?.passed !== false;
    if (!balanceCheckPassed && parsedResult.balanceCheck?.message) {
      checkMessages.push(parsedResult.balanceCheck.message);
    }

    if (priorStmt && parsedResult.periodFrom) {
      const priorEndStr = formatCalendarDate(priorStmt.periodTo);
      const currStartStr = parsedResult.periodFrom;
      const diffDays = Math.floor(
        (parseCalendarDate(currStartStr).getTime() - parseCalendarDate(priorEndStr).getTime()) / 86400000
      );
      if (diffDays > 1) {
        balanceCheckPassed = false;
        checkMessages.push(`STATEMENT_GAP: ${diffDays - 1} day gap between prior period (${priorEndStr}) and ${currStartStr}`);
      }
      if (
        priorStmt.closingBalance !== null &&
        parsedResult.openingBalance !== null &&
        toDecimal(priorStmt.closingBalance).minus(parsedResult.openingBalance).abs().gt(new Decimal('0.01'))
      ) {
        balanceCheckPassed = false;
        checkMessages.push('STATEMENT_GAP: opening balance does not match prior statement closing balance');
      }
    }

    // Cross-file duplicate row lookup via rowHash
    const hashes = [...new Set(parsedResult.rows.map((r) => r.rowHash))];
    const existingRows = hashes.length > 0
      ? await tx.bankStatementRow.findMany({
          where: {
            rowHash: { in: hashes },
            statement: {
              companyBankAccountId: stmt.companyBankAccountId,
              id: { not: statementId },
              status: { not: 'DISCARDED' },
            },
          },
          select: { id: true, rowHash: true },
        })
      : [];
    const existingByHash = new Map(existingRows.map((e) => [e.rowHash, e.id]));

    await tx.bankStatementRow.deleteMany({ where: { statementId } });

    const seenInThisStmt = new Map();
    let duplicateCount = 0;

    if (parsedResult.rows.length > 0) {
      const toInsert = parsedResult.rows.map((r) => {
        const dupId = existingByHash.get(r.rowHash) || seenInThisStmt.get(r.rowHash) || null;
        const isDup = Boolean(dupId || r.isDuplicateWithinFile);
        if (isDup) duplicateCount += 1;
        return {
          statementId,
          rowNumber: r.rowNumber,
          txnDate: parseCalendarDate(r.txnDate),
          valueDate: r.valueDate ? parseCalendarDate(r.valueDate) : null,
          description: r.description,
          rawReference: r.rawReference,
          debit: formatMoney(r.debit),
          credit: formatMoney(r.credit),
          runningBalance: r.runningBalance !== null ? formatMoney(r.runningBalance) : null,
          amount: formatMoney(r.amount),
          direction: r.direction,
          rawData: r.rawData,
          extractedRefs: r.extractedRefs,
          rowHash: r.rowHash,
          isDuplicateRow: isDup,
          duplicateOfRowId: dupId,
          matchStatus: 'UNMATCHED',
        };
      });

      await tx.bankStatementRow.createMany({ data: toInsert });
    }

    const nextStatus =
      !balanceCheckPassed || parsedResult.formatNeedsReview
        ? 'NEEDS_REVIEW'
        : 'READY_FOR_MATCHING';

    const updated = await tx.bankStatement.update({
      where: { id: statementId },
      data: {
        status: nextStatus,
        periodFrom: parsedResult.periodFrom ? parseCalendarDate(parsedResult.periodFrom) : null,
        periodTo: parsedResult.periodTo ? parseCalendarDate(parsedResult.periodTo) : null,
        openingBalance: parsedResult.openingBalance !== null ? formatMoney(parsedResult.openingBalance) : null,
        closingBalance: parsedResult.closingBalance !== null ? formatMoney(parsedResult.closingBalance) : null,
        totalRows: parsedResult.rows.length,
        matchedRows: 0,
        unmatchedRows: parsedResult.rows.length,
        ignoredRows: 0,
        duplicateRows: duplicateCount,
        headerInfo: parsedResult.headerInfo,
        balanceCheckPassed,
        balanceCheckMessage: checkMessages.length > 0 ? checkMessages.join(' | ') : null,
        version: { increment: 1 },
      },
      include: { companyBankAccount: true },
    });

    await emitDomainEvent(tx, {
      type: DOMAIN_EVENT_TYPES.BANK_STATEMENT_PARSED,
      entityType: 'BANK_STATEMENT',
      entityId: statementId,
      payload: {
        statementId,
        statementNumber: stmt.statementNumber,
        status: nextStatus,
        totalRows: parsedResult.rows.length,
        duplicateRows: duplicateCount,
        balanceCheckPassed,
      },
    });

    return updated;
  }, TX_OPTS);

  return serializeStatement(finalStmt);
}

/**
 * Reprocesses a statement with an explicit mapping or template, optionally saving the template.
 */
async function reprocessBankStatement(
  statementId,
  { templateId = null, columnMapping = null, headerRowIndex = null, dateFormat = 'DMY', saveTemplateName = null, pdfPassword = null },
  { actorUserId, ip = null, requestId = null }
) {
  const stmt = await prisma.bankStatement.findUnique({
    where: { id: statementId },
    include: { companyBankAccount: true },
  });
  if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');
  if (stmt.status === 'COMMITTED' || stmt.status === 'DISCARDED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot reprocess statement in status ${stmt.status}`);
  }

  let customTemplate = null;
  if (templateId) {
    customTemplate = await prisma.bankStatementTemplate.findUnique({ where: { id: templateId } });
    if (!customTemplate) throw new AppError('NOT_FOUND', 'Bank statement template not found');
  } else if (columnMapping) {
    customTemplate = { columnMapping, headerRowIndex, dateFormat };
    if (saveTemplateName) {
      const savedTpl = await prisma.bankStatementTemplate.create({
        data: {
          companyBankAccountId: stmt.companyBankAccountId,
          bankName: stmt.companyBankAccount?.bankName || null,
          name: String(saveTemplateName).trim(),
          columnMapping,
          headerRowIndex,
          dateFormat,
          createdById: actorUserId,
        },
      });
      await prisma.bankStatement.update({
        where: { id: statementId },
        data: { templateId: savedTpl.id },
      });
    }
  }

  const res = await processBankStatementParse(statementId, { customTemplate, pdfPassword });
  await logActivity(prisma, {
    userId: actorUserId,
    action: 'BANK_STATEMENT_REPROCESSED',
    entityType: 'bank_statement',
    entityId: statementId,
    after: { status: res.status, totalRows: res.totalRows },
    ip,
    requestId,
  });
  return res;
}

async function listBankStatements(query = {}) {
  const { page, pageSize, skip, take } = parsePagination(query, ['createdAt', 'periodTo', 'statementNumber'], '-createdAt');
  const where = {};
  if (query.companyBankAccountId) where.companyBankAccountId = query.companyBankAccountId;
  if (query.status) where.status = query.status;

  const [items, total] = await Promise.all([
    prisma.bankStatement.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        companyBankAccount: true,
        uploadedBy: { select: { id: true, userCode: true, name: true } },
      },
    }),
    prisma.bankStatement.count({ where }),
  ]);

  return { items: items.map(serializeStatement), meta: { page, pageSize, total } };
}

async function getBankStatementById(id) {
  const stmt = await prisma.bankStatement.findUnique({
    where: { id },
    include: {
      companyBankAccount: true,
      uploadedBy: { select: { id: true, userCode: true, name: true } },
    },
  });
  if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');
  return serializeStatement(stmt);
}

async function listStatementRows(statementId, query = {}) {
  const stmt = await prisma.bankStatement.findUnique({ where: { id: statementId } });
  if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');

  const { page, pageSize, skip, take } = parsePagination(query, ['rowNumber', 'txnDate', 'amount'], 'rowNumber');
  const where = { statementId };
  if (query.matchStatus) where.matchStatus = query.matchStatus;
  if (query.direction) where.direction = query.direction;
  if (query.q && String(query.q).trim()) {
    where.OR = [
      { description: { contains: String(query.q).trim(), mode: 'insensitive' } },
      { rawReference: { contains: String(query.q).trim(), mode: 'insensitive' } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.bankStatementRow.findMany({
      where,
      skip,
      take,
      orderBy: { rowNumber: 'asc' },
      include: {
        suggestedParty: { select: { id: true, code: true, name: true, type: true } },
        edits: { orderBy: { editedAt: 'desc' }, take: 5 },
      },
    }),
    prisma.bankStatementRow.count({ where }),
  ]);

  return { items: rows.map(serializeStatementRow), meta: { page, pageSize, total } };
}

/**
 * Edits extracted description/reference/date of a statement row while preserving immutable rawData.
 */
async function editStatementRow(
  rowId,
  { txnDate = null, valueDate = null, description = null, rawReference = null, reason },
  { actorUserId, ip = null, requestId = null }
) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Edit reason (min 3 chars) is required', [
      { field: 'reason', message: 'Edit reason required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.bankStatementRow.findUnique({
      where: { id: rowId },
      include: { statement: true },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Bank statement row not found');
    if (row.matchStatus === 'MATCHED') {
      throw new AppError('ALREADY_MATCHED', 'Cannot edit an already matched bank row; unmatch first');
    }

    const editsToCreate = [];
    const updateData = {};

    if (txnDate && formatCalendarDate(row.txnDate) !== txnDate) {
      const parsed = parseCalendarDate(txnDate);
      if (!parsed) throw new AppError('VALIDATION_ERROR', 'Invalid txnDate (YYYY-MM-DD)');
      editsToCreate.push({ rowId, editedById: actorUserId, fieldName: 'txnDate', oldValue: formatCalendarDate(row.txnDate), newValue: txnDate, reason: trimmedReason });
      updateData.txnDate = parsed;
    }
    if (valueDate !== null && valueDate !== undefined) {
      const parsedVal = valueDate ? parseCalendarDate(valueDate) : null;
      editsToCreate.push({ rowId, editedById: actorUserId, fieldName: 'valueDate', oldValue: row.valueDate ? formatCalendarDate(row.valueDate) : null, newValue: valueDate || null, reason: trimmedReason });
      updateData.valueDate = parsedVal;
    }
    if (description !== null && description !== undefined && String(description).trim() !== row.description) {
      const nextDesc = String(description).trim();
      editsToCreate.push({ rowId, editedById: actorUserId, fieldName: 'description', oldValue: row.description, newValue: nextDesc, reason: trimmedReason });
      updateData.description = nextDesc;
    }
    if (rawReference !== null && rawReference !== undefined && String(rawReference).trim() !== (row.rawReference || '')) {
      const nextRef = String(rawReference).trim() || null;
      editsToCreate.push({ rowId, editedById: actorUserId, fieldName: 'rawReference', oldValue: row.rawReference, newValue: nextRef, reason: trimmedReason });
      updateData.rawReference = nextRef;
    }

    if (editsToCreate.length === 0) {
      return serializeStatementRow(row);
    }

    const finalDesc = updateData.description ?? row.description;
    const finalRef = updateData.rawReference !== undefined ? updateData.rawReference : row.rawReference;
    const finalDateStr = updateData.txnDate ? formatCalendarDate(updateData.txnDate) : formatCalendarDate(row.txnDate);

    updateData.extractedRefs = extractBankReferences(finalDesc, finalRef);
    updateData.rowHash = computeRowHash({
      companyBankAccountId: row.statement.companyBankAccountId,
      txnDate: finalDateStr,
      debit: row.debit,
      credit: row.credit,
      description: finalDesc,
      runningBalance: row.runningBalance,
      seqIdx: row.rowNumber,
    });

    await tx.bankStatementRowEdit.createMany({ data: editsToCreate });
    const updated = await tx.bankStatementRow.update({
      where: { id: rowId },
      data: updateData,
      include: { edits: { orderBy: { editedAt: 'desc' } } },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_ROW_EDITED',
      entityType: 'bank_statement_row',
      entityId: rowId,
      after: { fieldsEdited: editsToCreate.map((e) => e.fieldName) },
      ip,
      requestId,
    });

    return serializeStatementRow(updated);
  });
}

async function ignoreStatementRow(rowId, { reason }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Ignore reason (min 3 chars) is required', [
      { field: 'reason', message: 'Ignore reason required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    const row = await tx.bankStatementRow.findUnique({ where: { id: rowId } });
    if (!row) throw new AppError('NOT_FOUND', 'Bank statement row not found');
    if (row.matchStatus === 'MATCHED') {
      throw new AppError('ALREADY_MATCHED', 'Cannot ignore an already matched bank row; unmatch first');
    }

    const updated = await tx.bankStatementRow.update({
      where: { id: rowId },
      data: { matchStatus: 'IGNORED', ignoreReason: trimmedReason },
    });
    await tx.bankMatchEvent.create({
      data: {
        rowId,
        statementId: row.statementId,
        eventType: 'ROW_IGNORED',
        actorId: actorUserId,
        details: { reason: trimmedReason },
      },
    });
    await recalculateStatementCounts(tx, row.statementId);
    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_ROW_IGNORED',
      entityType: 'bank_statement_row',
      entityId: rowId,
      after: { matchStatus: 'IGNORED', reason: trimmedReason },
      ip,
      requestId,
    });

    return serializeStatementRow(updated);
  });
}

async function commitBankStatement(statementId, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const stmt = await tx.bankStatement.findUnique({
      where: { id: statementId },
      include: { companyBankAccount: true },
    });
    if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');
    if (stmt.status === 'DISCARDED' || stmt.status === 'FAILED') {
      throw new AppError('INVALID_STATE_TRANSITION', `Cannot commit statement in status ${stmt.status}`);
    }

    const updated = await tx.bankStatement.update({
      where: { id: statementId },
      data: {
        status: 'COMMITTED',
        committedById: actorUserId,
        committedAt: new Date(),
        version: { increment: 1 },
      },
      include: { companyBankAccount: true },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_STATEMENT_COMMITTED',
      entityType: 'bank_statement',
      entityId: statementId,
      after: { status: 'COMMITTED' },
      ip,
      requestId,
    });

    return serializeStatement(updated);
  });
}

async function discardBankStatement(statementId, { reason }, { actorUserId, ip = null, requestId = null }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (trimmedReason.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Discard reason (min 3 chars) is required', [
      { field: 'reason', message: 'Discard reason required' },
    ]);
  }

  return prisma.$transaction(async (tx) => {
    const stmt = await tx.bankStatement.findUnique({ where: { id: statementId } });
    if (!stmt) throw new AppError('NOT_FOUND', 'Bank statement not found');
    if (stmt.status === 'DISCARDED') {
      throw new AppError('INVALID_STATE_TRANSITION', 'Bank statement is already discarded');
    }

    const activeMatches = await tx.bankMatch.count({
      where: { statementId, status: 'APPROVED' },
    });
    if (activeMatches > 0) {
      throw new AppError(
        'ALREADY_MATCHED',
        `Cannot discard statement with ${activeMatches} approved match(es); unmatch them first`
      );
    }

    // Delete pending suggestions cleanly before discarding
    await tx.bankMatch.deleteMany({
      where: { statementId, status: { in: ['SUGGESTED', 'REJECTED'] } },
    });

    const updated = await tx.bankStatement.update({
      where: { id: statementId },
      data: {
        status: 'DISCARDED',
        discardedById: actorUserId,
        discardedAt: new Date(),
        discardReason: trimmedReason,
        version: { increment: 1 },
      },
      include: { companyBankAccount: true },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'BANK_STATEMENT_DISCARDED',
      entityType: 'bank_statement',
      entityId: statementId,
      after: { status: 'DISCARDED', reason: trimmedReason },
      ip,
      requestId,
    });

    return serializeStatement(updated);
  });
}

// Templates & Aliases
async function listTemplates(query = {}) {
  const where = { isActive: true };
  if (query.companyBankAccountId) where.companyBankAccountId = query.companyBankAccountId;
  return prisma.bankStatementTemplate.findMany({
    where,
    include: { companyBankAccount: { select: { id: true, label: true, bankName: true, accountLast4: true } } },
    orderBy: { updatedAt: 'desc' },
  });
}

async function createTemplate(data, { actorUserId }) {
  return prisma.bankStatementTemplate.create({
    data: {
      companyBankAccountId: data.companyBankAccountId || null,
      bankName: data.bankName || null,
      name: String(data.name).trim(),
      columnMapping: data.columnMapping,
      headerRowIndex: data.headerRowIndex ?? null,
      dateFormat: data.dateFormat || 'DMY',
      skipPatterns: data.skipPatterns || null,
      createdById: actorUserId,
    },
  });
}

async function deleteTemplate(id) {
  const existing = await prisma.bankStatementTemplate.findUnique({ where: { id } });
  if (!existing) throw new AppError('NOT_FOUND', 'Template not found');
  return prisma.bankStatementTemplate.update({ where: { id }, data: { isActive: false } });
}

async function listPartyAliases(query = {}) {
  const where = {};
  if (query.partyId) where.partyId = query.partyId;
  return prisma.bankPartyAlias.findMany({
    where,
    include: { party: { select: { id: true, code: true, name: true, type: true } } },
    orderBy: { aliasText: 'asc' },
  });
}

async function createPartyAlias({ aliasText, partyId }, { actorUserId }) {
  const norm = String(aliasText || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (norm.length < 2) {
    throw new AppError('VALIDATION_ERROR', 'aliasText must be at least 2 characters');
  }
  const party = await prisma.party.findUnique({ where: { id: partyId }, select: { id: true } });
  if (!party) throw new AppError('NOT_FOUND', 'Party not found');

  return prisma.bankPartyAlias.upsert({
    where: { aliasNorm: norm },
    update: { partyId },
    create: {
      aliasText: String(aliasText).trim(),
      aliasNorm: norm,
      partyId,
      createdById: actorUserId,
    },
    include: { party: { select: { id: true, code: true, name: true, type: true } } },
  });
}

module.exports = {
  PARSE_BANK_STATEMENT_JOB,
  getBankSettings,
  maskBankAccount,
  serializeStatement,
  serializeStatementRow,
  recalculateStatementCounts,
  registerPdfStatementExtractor,
  uploadBankStatement,
  processBankStatementParse,
  reprocessBankStatement,
  listBankStatements,
  getBankStatementById,
  listStatementRows,
  editStatementRow,
  ignoreStatementRow,
  commitBankStatement,
  discardBankStatement,
  listTemplates,
  createTemplate,
  deleteTemplate,
  listPartyAliases,
  createPartyAlias,
};
