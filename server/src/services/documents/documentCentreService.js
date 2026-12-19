const crypto = require('crypto');
const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const { logActivity } = require('../activity.service');
const env = require('../../configs/env');
const { formatMoney } = require('../../utils/money');

function mapOwnerTypeToCategory(ownerType, kind, docType) {
  if (docType) return docType;
  const upper = String(ownerType || '').toUpperCase();
  if (upper === 'PURCHASE' || upper === 'PURCHASE_RETURN') return 'VENDOR_BILL';
  if (upper === 'PICKUP') return 'WEIGHBRIDGE_SLIP';
  if (upper === 'SALES_INVOICE') return 'SALES_INVOICE';
  if (upper === 'PURCHASE_IMPORT' || upper === 'VENDOR_IMPORT') return 'EXCEL_SHEET';
  if (upper === 'BANK_STATEMENT') return 'BANK_STATEMENT';
  if (upper === 'RECEIPT') return kind === 'receipt_voucher' ? 'RECEIPT_VOUCHER' : 'PAYMENT_SCREENSHOT';
  if (upper === 'PAYMENT') return kind === 'payment_voucher' ? 'PAYMENT_VOUCHER' : 'PAYMENT_SCREENSHOT';
  return 'OTHER';
}

function canViewOwnerType(ownerType, perms) {
  const upper = String(ownerType || '').toUpperCase();
  switch (upper) {
    case 'PURCHASE':
      return perms.has('purchases.view') || perms.has('purchases.view.all');
    case 'PURCHASE_RETURN':
      return perms.has('purchases.return.view') || perms.has('purchases.view.all');
    case 'PICKUP':
      return perms.has('pickups.view') || perms.has('pickups.view.all');
    case 'SALES_INVOICE':
      return perms.has('sales.invoice.view') || perms.has('sales.invoice.view.all') || perms.has('sales.view');
    case 'RECEIPT':
      return (perms.has('receipts.view') || perms.has('receipts.view.all'))
        && (perms.has('receipts.attachments.view') || perms.has('receipts.screenshots'));
    case 'PAYMENT':
      return perms.has('payments.view') && (perms.has('payments.attachments.view') || perms.has('payments.view'));
    case 'EXPENSE':
      return perms.has('expenses.view') && (perms.has('expenses.attachments.view') || perms.has('expenses.view'));
    case 'STOCK_DOCUMENT':
      return perms.has('inventory.view') || perms.has('inventory.ledger.view');
    case 'PURCHASE_IMPORT':
      return perms.has('imports.purchases.view') || perms.has('imports.purchases.view.all');
    case 'BANK_STATEMENT':
      return perms.has('bank.statements.view');
    default:
      // Fail closed: unknown entity types are hidden
      return false;
  }
}

function hasAllScope(ownerType, perms) {
  const upper = String(ownerType || '').toUpperCase();
  switch (upper) {
    case 'PURCHASE':
      return perms.has('purchases.view.all');
    case 'PURCHASE_RETURN':
      return perms.has('purchases.view.all');
    case 'PICKUP':
      return perms.has('pickups.view.all');
    case 'SALES_INVOICE':
      return perms.has('sales.invoice.view.all');
    case 'RECEIPT':
      return perms.has('receipts.view.all');
    case 'PURCHASE_IMPORT':
      return perms.has('imports.purchases.view.all');
    case 'BANK_STATEMENT':
    case 'PAYMENT':
    case 'EXPENSE':
    case 'STOCK_DOCUMENT':
      return true;
    default:
      return false;
  }
}

function createSignedUrl(storageKey, originalName, mode = 'download') {
  const driver = getStorageDriver();
  if (typeof driver.getSignedUrl === 'function') {
    return driver.getSignedUrl(storageKey, {
      expiresInSeconds: env.SIGNED_URL_TTL_SECONDS || 120,
      fileName: originalName,
      disposition: mode === 'preview' ? 'inline' : 'attachment',
    });
  }
  const expires = Math.floor(Date.now() / 1000) + (env.SIGNED_URL_TTL_SECONDS || 120);
  const sig = crypto
    .createHmac('sha256', env.SIGNED_URL_SECRET || 'local-dev-secret')
    .update(`${storageKey}:${expires}`)
    .digest('hex');
  return `/api/v1/files/download/${sig}?key=${encodeURIComponent(storageKey)}&exp=${expires}`;
}

/**
 * Loads linked transaction metadata (number, party, amount, date, createdById)
 * and enforces OWN-scope visibility per entity.
 */
async function loadParentMap(type, ids) {
  const uniqueIds = [...new Set(ids.filter((x) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))];
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  const upper = type.toUpperCase();
  if (upper === 'PURCHASE') {
    const rows = await prisma.purchase.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, voucherNumber: true, purchaseDate: true, netPayable: true,
        createdById: true, vendorId: true, vendor: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.voucherNumber,
        partyId: r.vendorId,
        partyName: r.vendor?.name || null,
        amount: formatMoney(r.netPayable),
        documentDate: r.purchaseDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'PURCHASE_RETURN') {
    const rows = await prisma.purchaseReturn.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, voucherNumber: true, returnDate: true, netAmount: true,
        createdById: true, vendorId: true, vendor: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.voucherNumber,
        partyId: r.vendorId,
        partyName: r.vendor?.name || null,
        amount: formatMoney(r.netAmount),
        documentDate: r.returnDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'PICKUP') {
    const rows = await prisma.pickup.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, pickupNumber: true, scheduledDate: true, createdById: true,
        vendorId: true, vendor: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.pickupNumber,
        partyId: r.vendorId,
        partyName: r.vendor?.name || null,
        amount: null,
        documentDate: r.scheduledDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'SALES_INVOICE') {
    const rows = await prisma.salesInvoice.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, invoiceNumber: true, invoiceDate: true, grandTotal: true,
        createdById: true, customerId: true, customer: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.invoiceNumber,
        partyId: r.customerId,
        partyName: r.customer?.name || null,
        amount: formatMoney(r.grandTotal),
        documentDate: r.invoiceDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'RECEIPT') {
    const rows = await prisma.receipt.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, receiptNumber: true, receiptDate: true, receivedAmount: true,
        createdById: true, customerId: true, customer: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.receiptNumber,
        partyId: r.customerId,
        partyName: r.customer?.name || null,
        amount: formatMoney(r.receivedAmount),
        documentDate: r.receiptDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'PAYMENT') {
    const rows = await prisma.payment.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, paymentNumber: true, paymentDate: true, amount: true,
        createdById: true, partyId: true, party: { select: { name: true } },
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.paymentNumber,
        partyId: r.partyId,
        partyName: r.party?.name || null,
        amount: formatMoney(r.amount),
        documentDate: r.paymentDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'EXPENSE') {
    const rows = await prisma.expense.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true, expenseNumber: true, expenseDate: true, totalAmount: true,
        createdById: true, payeeName: true,
      },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.expenseNumber,
        partyId: null,
        partyName: r.payeeName || null,
        amount: formatMoney(r.totalAmount),
        documentDate: r.expenseDate,
        ownerUserId: r.createdById,
      });
    }
  } else if (upper === 'STOCK_DOCUMENT') {
    const rows = await prisma.stockDocument.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, documentNumber: true, documentDate: true, createdById: true },
    });
    for (const r of rows) {
      map.set(r.id, {
        number: r.documentNumber,
        partyId: null,
        partyName: null,
        amount: null,
        documentDate: r.documentDate,
        ownerUserId: r.createdById,
      });
    }
  }

  return map;
}

async function gatherVisibleDocuments(user, perms, query = {}) {
  const isOwner = user.roleCode === 'OW';
  const docs = [];

  // 1. M0 Attachments
  const attachments = await prisma.attachment.findMany({
    where: { deletedAt: null },
    include: { uploadedBy: { select: { id: true, name: true, userCode: true } } },
    orderBy: { createdAt: 'desc' },
    take: 2000,
  });

  // Group owner IDs by normalized ownerType for batch parent lookup
  const idsByType = new Map();
  for (const att of attachments) {
    const t = String(att.ownerType || '').toUpperCase();
    if (!isOwner && !canViewOwnerType(t, perms)) continue;
    if (!idsByType.has(t)) idsByType.set(t, []);
    idsByType.get(t).push(att.ownerId);
  }

  const parentMaps = new Map();
  for (const [t, ids] of idsByType.entries()) {
    parentMaps.set(t, await loadParentMap(t, ids));
  }

  for (const att of attachments) {
    const t = String(att.ownerType || '').toUpperCase();
    if (!isOwner && !canViewOwnerType(t, perms)) continue;

    const parent = parentMaps.get(t)?.get(att.ownerId) || null;
    if (!isOwner && !hasAllScope(t, perms)) {
      const ownerUserId = parent?.ownerUserId || att.uploadedById;
      if (ownerUserId !== user.id) continue;
    }

    const category = mapOwnerTypeToCategory(t, att.kind, att.documentType);
    docs.push({
      documentId: `ATT:${att.id}`,
      source: 'ATTACHMENT',
      rawId: att.id,
      category,
      fileName: att.originalName,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      storageKey: att.storedKey,
      uploadedById: att.uploadedById,
      uploadedBy: att.uploadedBy?.name || null,
      uploadedAt: att.createdAt,
      linkedType: t,
      linkedId: att.ownerId,
      linkedNumber: parent?.number || null,
      partyId: parent?.partyId || null,
      partyName: parent?.partyName || null,
      amount: parent?.amount || null,
      documentDate: parent?.documentDate || null,
    });
  }

  // 2. M4 Purchase Import Files
  if (isOwner || canViewOwnerType('PURCHASE_IMPORT', perms)) {
    const impWhere = {};
    if (!isOwner && !hasAllScope('PURCHASE_IMPORT', perms)) {
      impWhere.uploadedById = user.id;
    }
    const importFiles = await prisma.purchaseImportFile.findMany({
      where: impWhere,
      include: {
        batch: { select: { batchNumber: true } },
        vendor: { select: { id: true, name: true } },
        uploadedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    for (const f of importFiles) {
      docs.push({
        documentId: `IMP:${f.id}`,
        source: 'PURCHASE_IMPORT',
        rawId: f.id,
        category: 'EXCEL_SHEET',
        fileName: f.originalName,
        mimeType: f.mimeDetected,
        sizeBytes: f.sizeBytes,
        storageKey: f.storageKey,
        uploadedById: f.uploadedById,
        uploadedBy: f.uploadedBy?.name || null,
        uploadedAt: f.createdAt,
        linkedType: 'PURCHASE_IMPORT',
        linkedId: f.id,
        linkedNumber: f.batch?.batchNumber || null,
        partyId: f.vendorId || null,
        partyName: f.vendor?.name || null,
        amount: null,
        documentDate: f.createdAt,
      });
    }
  }

  // 3. M7 Bank Statements (visible strictly to OW & bank.statements.view)
  if (isOwner || canViewOwnerType('BANK_STATEMENT', perms)) {
    const bankStatements = await prisma.bankStatement.findMany({
      include: {
        uploadedBy: { select: { id: true, name: true } },
        companyBankAccount: { select: { bankName: true, label: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    for (const bs of bankStatements) {
      docs.push({
        documentId: `BST:${bs.id}`,
        source: 'BANK_STATEMENT',
        rawId: bs.id,
        category: 'BANK_STATEMENT',
        fileName: bs.originalName,
        mimeType: bs.mimeDetected,
        sizeBytes: bs.sizeBytes,
        storageKey: bs.storageKey,
        uploadedById: bs.uploadedById,
        uploadedBy: bs.uploadedBy?.name || null,
        uploadedAt: bs.createdAt,
        linkedType: 'BANK_STATEMENT',
        linkedId: bs.id,
        linkedNumber: bs.statementNumber,
        partyId: null,
        partyName: bs.companyBankAccount?.label || bs.companyBankAccount?.bankName || null,
        amount: null,
        documentDate: bs.periodTo || bs.createdAt,
      });
    }
  }

  // Apply search & filters
  let filtered = docs;
  if (query.category) filtered = filtered.filter((d) => d.category === query.category);
  if (query.linkedType) filtered = filtered.filter((d) => d.linkedType === String(query.linkedType).toUpperCase());
  if (query.linkedNumber) {
    const term = String(query.linkedNumber).toLowerCase();
    filtered = filtered.filter((d) => (d.linkedNumber || '').toLowerCase().includes(term));
  }
  if (query.partyId) filtered = filtered.filter((d) => d.partyId === query.partyId);
  if (query.uploadedById) filtered = filtered.filter((d) => d.uploadedById === query.uploadedById);
  if (query.mimeType) {
    const mTerm = String(query.mimeType).toLowerCase();
    filtered = filtered.filter((d) => (d.mimeType || '').toLowerCase().includes(mTerm));
  }
  if (query.q) {
    const q = String(query.q).toLowerCase();
    filtered = filtered.filter(
      (d) =>
        (d.fileName || '').toLowerCase().includes(q)
        || (d.linkedNumber || '').toLowerCase().includes(q)
        || (d.partyName || '').toLowerCase().includes(q)
    );
  }
  if (query.from) {
    const fromDt = new Date(`${query.from}T00:00:00.000Z`);
    filtered = filtered.filter((d) => new Date(d.uploadedAt) >= fromDt);
  }
  if (query.to) {
    const toDt = new Date(`${query.to}T23:59:59.999Z`);
    filtered = filtered.filter((d) => new Date(d.uploadedAt) <= toDt);
  }

  // Sort
  const sortField = String(query.sort || '-uploadedAt');
  const desc = sortField.startsWith('-');
  const key = desc ? sortField.slice(1) : sortField;
  filtered.sort((a, b) => {
    const va = a[key] ?? '';
    const vb = b[key] ?? '';
    if (va instanceof Date || vb instanceof Date) {
      return desc ? new Date(vb) - new Date(va) : new Date(va) - new Date(vb);
    }
    if (typeof va === 'number' && typeof vb === 'number') {
      return desc ? vb - va : va - vb;
    }
    return desc ? String(vb).localeCompare(String(va)) : String(va).localeCompare(String(vb));
  });

  return filtered;
}

function stripStorageKey(doc) {
  const { storageKey: _storageKey, ...safe } = doc;
  return safe;
}

async function listDocuments(user, perms, query = {}) {
  const all = await gatherVisibleDocuments(user, perms, query);
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
  const totalBytes = all.reduce((s, d) => s + (Number(d.sizeBytes) || 0), 0);
  const slice = all.slice((page - 1) * pageSize, page * pageSize).map(stripStorageKey);

  return {
    items: slice,
    meta: { page, pageSize, total: all.length, totalBytes },
  };
}

async function getDocumentById(user, perms, docId) {
  const all = await gatherVisibleDocuments(user, perms, {});
  const found = all.find((d) => d.documentId === docId);
  if (!found) throw new AppError('NOT_FOUND', 'Document not found or access denied');
  return found;
}

async function getDocumentAccessUrl(user, perms, docId, { mode = 'download', ip = null, requestId = null } = {}) {
  const doc = await getDocumentById(user, perms, docId);
  const url = createSignedUrl(doc.storageKey, doc.fileName, mode);

  await logActivity(prisma, {
    userId: user.id,
    action: mode === 'preview' ? 'DOCUMENT_PREVIEWED' : 'DOCUMENT_DOWNLOADED',
    entityType: doc.linkedType.toLowerCase(),
    entityId: doc.linkedId,
    after: { documentId: doc.documentId, fileName: doc.fileName, category: doc.category },
    ip,
    requestId,
  });

  return {
    documentId: doc.documentId,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    url,
    expiresInSeconds: env.SIGNED_URL_TTL_SECONDS || 120,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  };
}

async function getByEntity(user, perms, entityType, entityId) {
  const all = await gatherVisibleDocuments(user, perms, { linkedType: entityType });
  return all.filter((d) => d.linkedId === entityId).map(stripStorageKey);
}

async function getByParty(user, perms, partyId) {
  const all = await gatherVisibleDocuments(user, perms, { partyId });
  return all.map(stripStorageKey);
}

async function getSummary(user, perms) {
  const all = await gatherVisibleDocuments(user, perms, {});
  const byCategory = {};
  const byMonth = {};
  let totalCount = 0;
  let totalBytes = 0;

  for (const d of all) {
    totalCount += 1;
    const sz = Number(d.sizeBytes) || 0;
    totalBytes += sz;
    byCategory[d.category] = byCategory[d.category] || { count: 0, sizeBytes: 0 };
    byCategory[d.category].count += 1;
    byCategory[d.category].sizeBytes += sz;

    const month = new Date(d.uploadedAt).toISOString().slice(0, 7);
    byMonth[month] = byMonth[month] || { count: 0, sizeBytes: 0 };
    byMonth[month].count += 1;
    byMonth[month].sizeBytes += sz;
  }

  return { totalCount, totalBytes, byCategory, byMonth };
}

module.exports = {
  listDocuments,
  getDocumentById,
  getDocumentAccessUrl,
  getByEntity,
  getByParty,
  getSummary,
  stripStorageKey,
};
