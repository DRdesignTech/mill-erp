const path = require('path');
const ExcelJS = require('exceljs');
const { parse: parseCsvSync } = require('csv-parse/sync');
const env = require('../configs/env');
const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { parsePagination } = require('../utils/pagination');
const { detectFileSignature } = require('../utils/filenames');
const { encryptSecret } = require('../utils/encryption');
const { createPartySchema, partyBankBodySchema, assertGstinMatchesState } = require('../utils/partyValidators');
const fileService = require('./file.service');
const { createPartyInTx } = require('./party.service');
const { logActivity } = require('./activity.service');

const VENDOR_HEADERS = [
  'Name', 'Contact Person', 'Mobile', 'Email', 'Address', 'City', 'State', 'Pincode',
  'GSTIN', 'PAN', 'Vendor Type', 'Payment Terms Days', 'Opening Balance', 'Opening Balance Side',
  'Bank Account Holder', 'Bank Name', 'IFSC', 'Account Number',
];

const CUSTOMER_HEADERS = [
  'Name', 'Contact Person', 'Mobile', 'Email', 'Address', 'City', 'State', 'Pincode',
  'GSTIN', 'PAN', 'Billing Address', 'Shipping Address', 'Credit Limit', 'Payment Terms Days',
  'Opening Balance', 'Opening Balance Side', 'Bank Account Holder', 'Bank Name', 'IFSC', 'Account Number',
];

function normalizeHeader(h) {
  return String(h || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function neutralizeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function extractExcelCellText(cell) {
  const val = cell?.value;
  if (val === null || val === undefined) return { text: '', formulaError: false };
  if (typeof val === 'object') {
    if (val.formula !== undefined || val.sharedFormula !== undefined) {
      if (val.result !== undefined && val.result !== null && typeof val.result !== 'object') {
        return { text: String(val.result).trim(), formulaError: false };
      }
      return { text: '', formulaError: true };
    }
    if (val.richText && Array.isArray(val.richText)) {
      return { text: val.richText.map((r) => r.text).join('').trim(), formulaError: false };
    }
    if (val.text !== undefined) {
      return { text: String(val.text).trim(), formulaError: false };
    }
    if (val instanceof Date) {
      return { text: val.toISOString().slice(0, 10), formulaError: false };
    }
  }
  return { text: String(val).trim(), formulaError: false };
}

async function generateTemplate(type) {
  const isVendor = type === 'VENDOR';
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Template');
  const headers = isVendor ? VENDOR_HEADERS : CUSTOMER_HEADERS;
  sheet.addRow(headers);

  if (isVendor) {
    sheet.addRow([
      'Shree Ganesh Agro Mandi', 'Ramesh Agrawal', '9822100001', 'ganesh@demo.in',
      'Shop 12, Gondia Mandi Yard', 'Gondia', 'Maharashtra', '441614',
      '27AABCS1101A1Z1', 'AABCS1101A', 'Market Vendor', '7', '0', '',
      'Shree Ganesh Agro Mandi', 'State Bank of India', 'SBIN0000376', '30948271001',
    ]);
  } else {
    sheet.addRow([
      'Metro Wholesale Grocers', 'Anil Sethi', '9720100001', 'metro@demo.in',
      'Sitabuldi Wholesale Market', 'Nagpur', 'Maharashtra', '440001',
      '27AABCM2101A1Z1', 'AABCM2101A', 'Sitabuldi Market, Nagpur', 'Sitabuldi Market, Nagpur',
      '500000', '15', '0', '', 'Metro Wholesale Grocers', 'HDFC Bank', 'HDFC0001245', '50200084729101',
    ]);
  }

  // Format all cells as text so Excel keeps leading zeros / long account numbers intact
  sheet.columns.forEach((col) => {
    col.width = 22;
    col.numFmt = '@';
  });

  const notes = wb.addWorksheet('Notes');
  notes.addRow(['Column', 'Required', 'Format / Notes']);
  notes.addRow(['Name', 'Yes', 'Party business name (2-160 chars)']);
  notes.addRow(['Mobile', 'Yes', '10-digit Indian mobile starting 6-9']);
  notes.addRow(['Email', 'No', 'Valid email address']);
  notes.addRow(['Pincode', 'No', '6 digits']);
  notes.addRow(['GSTIN', 'No', '15-char GSTIN; first 2 digits must match State']);
  notes.addRow(['PAN', 'No', '10-char PAN (e.g. AABCS1101A)']);
  if (isVendor) {
    notes.addRow(['Vendor Type', 'No', 'One of: Market Vendor, Supplier, Farmer, Other']);
  } else {
    notes.addRow(['Credit Limit', 'No', 'Non-negative amount in rupees']);
  }
  notes.addRow(['Opening Balance / Side', 'No', 'Non-negative; Side (DR or CR) required when balance > 0']);
  notes.addRow(['Bank Account Holder / Bank Name / IFSC / Account Number', 'No', 'Optional; if any bank field is entered, all 4 are required (IFSC 11 chars, Account 6-20 digits)']);

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    fileName: isVendor ? 'vendor_import_template.xlsx' : 'customer_import_template.xlsx',
    buffer,
  };
}

async function parseRowsFromBuffer(buffer, originalName) {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (ext === '.xls') {
    throw new AppError(
      'VALIDATION_ERROR',
      'Legacy .xls format is not supported for party import. Please save the file as .xlsx or .csv and re-upload.',
      [{ field: 'file', message: 'Save as .xlsx or .csv' }]
    );
  }

  const sig = detectFileSignature(buffer, originalName);
  if (!sig || (sig.ext !== 'xlsx' && sig.ext !== 'csv')) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Unsupported file format for party import. Allowed: .xlsx and .csv',
      [{ field: 'file', message: 'Only valid .xlsx and .csv files are accepted' }]
    );
  }

  if (sig.ext === 'csv') {
    const records = parseCsvSync(buffer, {
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    });
    if (!records || records.length < 2) {
      throw new AppError('VALIDATION_ERROR', 'File must contain a header row and at least one data row');
    }
    const headers = records[0].map(normalizeHeader);
    const rows = records.slice(1).map((cols, idx) => {
      const obj = {};
      headers.forEach((h, i) => {
        if (h) obj[h] = String(cols[i] ?? '').trim();
      });
      return { rowNumber: idx + 2, raw: obj, hasFormulaError: false };
    });
    return rows;
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheet = wb.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new AppError('VALIDATION_ERROR', 'Excel workbook must contain a header row and at least one data row');
  }

  const headerRow = sheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber] = normalizeHeader(extractExcelCellText(cell).text);
  });

  const parsedRows = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const obj = {};
    let hasValue = false;
    let formulaError = false;

    for (let c = 1; c < headers.length; c++) {
      const h = headers[c];
      if (!h) continue;
      const extracted = extractExcelCellText(row.getCell(c));
      if (extracted.formulaError) formulaError = true;
      if (extracted.text !== '') hasValue = true;
      obj[h] = extracted.text;
    }

    if (hasValue || formulaError) {
      parsedRows.push({ rowNumber: r, raw: obj, hasFormulaError: formulaError });
    }
  }

  if (parsedRows.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'No data rows found in uploaded file');
  }
  return parsedRows;
}

async function uploadAndValidateImport({ file, type, actorUserId, ip = null, requestId = null }) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('VALIDATION_ERROR', 'Import file is required', [
      { field: 'file', message: 'Attach a .xlsx or .csv file' },
    ]);
  }
  if (file.buffer.length > env.IMPORT_MAX_UPLOAD_BYTES) {
    throw new AppError('PAYLOAD_TOO_LARGE', `Import file exceeds maximum size (${env.IMPORT_MAX_UPLOAD_MB} MB)`);
  }

  const parsedRows = await parseRowsFromBuffer(file.buffer, file.originalname);
  if (parsedRows.length > env.IMPORT_MAX_ROWS) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Import contains ${parsedRows.length} rows, exceeding maximum allowed (${env.IMPORT_MAX_ROWS})`,
      [{ field: 'file', message: `Maximum ${env.IMPORT_MAX_ROWS} rows allowed` }]
    );
  }

  const attachment = await fileService.uploadFile({
    file,
    ownerType: 'party_import',
    ownerId: type,
    kind: 'party_import_sheet',
    actorUserId,
    ip,
    requestId,
  });

  const [vendorTypes, existingParties] = await Promise.all([
    prisma.vendorType.findMany({ where: { isActive: true } }),
    prisma.party.findMany({
      where: { type },
      select: { id: true, code: true, name: true, mobile: true, gstin: true },
    }),
  ]);

  const vtMap = new Map(vendorTypes.map((v) => [v.name.toLowerCase(), v.id]));
  const allowedVtNames = vendorTypes.map((v) => v.name).join(', ');

  const dbGstinSet = new Set(existingParties.filter((p) => p.gstin).map((p) => p.gstin.toUpperCase()));
  const dbNameMobileSet = new Set(existingParties.map((p) => `${p.name.trim().toLowerCase()}|${p.mobile}`));

  const fileGstinSet = new Set();
  const fileNameMobileSet = new Set();

  let validCount = 0;
  let errorCount = 0;
  let duplicateCount = 0;

  const validatedRows = parsedRows.map(({ rowNumber, raw, hasFormulaError }) => {
    const errors = [];
    if (hasFormulaError) {
      errors.push({ field: 'row', message: 'Uncached formula cell is not allowed; convert formulas to plain text values' });
    }

    const rawVendorType = raw['vendor type'] || '';
    let vendorTypeId = null;
    if (type === 'VENDOR' && rawVendorType) {
      vendorTypeId = vtMap.get(rawVendorType.toLowerCase()) || null;
      if (!vendorTypeId) {
        errors.push({
          field: 'vendorType',
          message: `Unknown vendor type "${rawVendorType}". Allowed: ${allowedVtNames}`,
        });
      }
    }

    const candidate = {
      type,
      name: raw['name'] || '',
      contactPerson: raw['contact person'] || null,
      mobile: raw['mobile'] || '',
      email: raw['email'] || null,
      addressLine1: raw['address'] || raw['address line 1'] || null,
      city: raw['city'] || null,
      state: raw['state'] || null,
      pincode: raw['pincode'] || null,
      gstin: raw['gstin'] ? raw['gstin'].toUpperCase() : null,
      pan: raw['pan'] ? raw['pan'].toUpperCase() : null,
      vendorTypeId,
      billingAddress: type === 'CUSTOMER' ? (raw['billing address'] || raw['address'] || null) : null,
      shippingAddress: type === 'CUSTOMER' ? (raw['shipping address'] || raw['address'] || null) : null,
      creditLimit: type === 'CUSTOMER' && raw['credit limit'] ? Number(raw['credit limit']) : null,
      paymentTermsDays: raw['payment terms days'] ? Number(raw['payment terms days']) : 0,
      openingBalance: raw['opening balance'] ? Number(raw['opening balance']) : 0,
      openingBalanceSide: raw['opening balance side'] ? raw['opening balance side'].toUpperCase() : null,
    };

    const zodRes = createPartySchema.safeParse(candidate);
    if (!zodRes.success) {
      for (const issue of zodRes.error.issues) {
        errors.push({ field: issue.path.join('.') || 'row', message: issue.message });
      }
    } else {
      try {
        assertGstinMatchesState(zodRes.data.gstin, zodRes.data.state);
      } catch (e) {
        errors.push({ field: 'gstin', message: e.message });
      }
    }

    let bankPayload = null;
    const hasAnyBank = Boolean(
      raw['bank account holder'] || raw['bank name'] || raw['ifsc'] || raw['account number']
    );
    if (hasAnyBank) {
      const bankCandidate = {
        accountHolder: raw['bank account holder'] || raw['name'] || '',
        bankName: raw['bank name'] || '',
        ifsc: raw['ifsc'] || '',
        accountNumber: raw['account number'] || '',
      };
      const bRes = partyBankBodySchema.safeParse(bankCandidate);
      if (!bRes.success) {
        for (const issue of bRes.error.issues) {
          errors.push({ field: `bank.${issue.path.join('.')}`, message: issue.message });
        }
      } else {
        bankPayload = bRes.data;
      }
    }

    let status = 'VALID';
    if (errors.length > 0) {
      status = 'ERROR';
      errorCount++;
    } else {
      const validated = zodRes.data;
      const nmKey = `${validated.name.toLowerCase()}|${validated.mobile}`;
      const gstKey = validated.gstin || null;

      const isDupDb = (gstKey && dbGstinSet.has(gstKey)) || dbNameMobileSet.has(nmKey);
      const isDupFile = (gstKey && fileGstinSet.has(gstKey)) || fileNameMobileSet.has(nmKey);

      if (isDupDb || isDupFile) {
        status = 'DUPLICATE';
        duplicateCount++;
        errors.push({
          field: gstKey && (dbGstinSet.has(gstKey) || fileGstinSet.has(gstKey)) ? 'gstin' : 'name/mobile',
          message: isDupDb ? 'Duplicate of existing database record' : 'Duplicate row inside uploaded file',
        });
      } else {
        if (gstKey) fileGstinSet.add(gstKey);
        fileNameMobileSet.add(nmKey);
        validCount++;
      }
    }

    return {
      rowNumber,
      raw,
      mapped: status === 'VALID' ? { party: zodRes.data, bank: bankPayload } : null,
      status,
      errors: errors.length > 0 ? errors : null,
    };
  });

  return prisma.$transaction(async (tx) => {
    const batch = await tx.partyImportBatch.create({
      data: {
        type,
        fileName: attachment.originalName,
        attachmentId: attachment.id,
        status: 'VALIDATED',
        totalRows: validatedRows.length,
        validRows: validCount,
        errorRows: errorCount,
        duplicateRows: duplicateCount,
        committedRows: 0,
        createdById: actorUserId,
      },
    });

    await tx.partyImportRow.createMany({
      data: validatedRows.map((r) => ({
        batchId: batch.id,
        rowNumber: r.rowNumber,
        raw: r.raw,
        mapped: r.mapped,
        status: r.status,
        errors: r.errors,
      })),
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_IMPORT_VALIDATED',
      entityType: 'party_import_batch',
      entityId: batch.id,
      after: {
        type: batch.type,
        fileName: batch.fileName,
        totalRows: batch.totalRows,
        validRows: batch.validRows,
        errorRows: batch.errorRows,
        duplicateRows: batch.duplicateRows,
      },
      ip,
      requestId,
    });

    return batch;
  });
}

async function getImportBatch(id) {
  const batch = await prisma.partyImportBatch.findUnique({ where: { id } });
  if (!batch) {
    throw new AppError('NOT_FOUND', 'Import batch not found');
  }
  return batch;
}

async function listImportRows(batchId, query = {}) {
  await getImportBatch(batchId);
  const { page, pageSize, skip, take } = parsePagination(query, ['rowNumber'], 'rowNumber');
  const where = { batchId };
  if (query.status) {
    where.status = String(query.status).toUpperCase();
  }

  const [items, total] = await Promise.all([
    prisma.partyImportRow.findMany({
      where,
      skip,
      take,
      orderBy: { rowNumber: 'asc' },
    }),
    prisma.partyImportRow.count({ where }),
  ]);

  return { items, meta: { page, pageSize, total } };
}

async function exportErrorsCsv(batchId) {
  const batch = await getImportBatch(batchId);
  const badRows = await prisma.partyImportRow.findMany({
    where: {
      batchId,
      status: { in: ['ERROR', 'DUPLICATE'] },
    },
    orderBy: { rowNumber: 'asc' },
  });

  const headers = batch.type === 'VENDOR' ? VENDOR_HEADERS : CUSTOMER_HEADERS;
  const csvHeader = ['Row Number', 'Status', 'Errors', ...headers].map(neutralizeCsvCell).join(',');
  const lines = [csvHeader];

  for (const r of badRows) {
    const errMsg = Array.isArray(r.errors)
      ? r.errors.map((e) => `${e.field}: ${e.message}`).join('; ')
      : '';
    const rawObj = r.raw || {};
    const rawCells = headers.map((h) => rawObj[normalizeHeader(h)] ?? '');
    lines.push([r.rowNumber, r.status, errMsg, ...rawCells].map(neutralizeCsvCell).join(','));
  }

  return {
    fileName: `import_errors_${batch.id.slice(0, 8)}.csv`,
    csv: lines.join('\r\n'),
  };
}

async function commitImportBatch(batchId, { actorUserId, ip = null, requestId = null }) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw`
      SELECT id, type, status, valid_rows
      FROM "party_import_batches"
      WHERE "id" = ${batchId}::uuid
      FOR UPDATE
    `;
    if (!locked || locked.length === 0) {
      throw new AppError('NOT_FOUND', 'Import batch not found');
    }

    const batchRow = locked[0];
    if (batchRow.status !== 'VALIDATED') {
      throw new AppError('CONFLICT', `Import batch cannot be committed (current status: ${batchRow.status})`);
    }

    const validRows = await tx.partyImportRow.findMany({
      where: { batchId, status: 'VALID' },
      orderBy: { rowNumber: 'asc' },
    });

    let committedCount = 0;
    for (const row of validRows) {
      const mapped = row.mapped;
      const party = await createPartyInTx(
        tx,
        { ...mapped.party, allowDuplicate: false },
        { actorUserId, ip, requestId }
      );

      if (mapped.bank) {
        await tx.partyBankAccount.create({
          data: {
            partyId: party.id,
            accountHolder: mapped.bank.accountHolder,
            bankName: mapped.bank.bankName,
            accountNumberEnc: encryptSecret(mapped.bank.accountNumber),
            accountLast4: String(mapped.bank.accountNumber).slice(-4),
            ifsc: mapped.bank.ifsc,
            isPrimary: true,
            createdById: actorUserId,
            updatedById: actorUserId,
          },
        });
      }

      await tx.partyImportRow.update({
        where: { id: row.id },
        data: { status: 'COMMITTED', partyId: party.id },
      });
      committedCount++;
    }

    const updatedBatch = await tx.partyImportBatch.update({
      where: { id: batchId },
      data: {
        status: 'COMMITTED',
        committedRows: committedCount,
        committedAt: new Date(),
      },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'PARTY_IMPORT_COMMITTED',
      entityType: 'party_import_batch',
      entityId: batchId,
      after: { committedRows: committedCount },
      ip,
      requestId,
    });

    return updatedBatch;
  });
}

module.exports = {
  generateTemplate,
  uploadAndValidateImport,
  getImportBatch,
  listImportRows,
  exportErrorsCsv,
  commitImportBatch,
};
