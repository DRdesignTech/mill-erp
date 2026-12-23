const { prisma } = require('../../lib/prisma');
const env = require('../../configs/env');
const { DEFAULT_SETTINGS } = require('../../configs/constants');
const { AppError } = require('../../utils/errors');
const { detectFileSignature } = require('../../utils/filenames');
const { signPayload, verifySignedPayload } = require('../../utils/crypto');
const { getStorageDriver } = require('../../lib/storage/storageFactory');
const fileService = require('../file.service');
const { logActivity } = require('../activity.service');

const ALLOWED_FINANCE_ATTACHMENT_EXTS = new Set(['pdf', 'jpg', 'png']);

function serializeAttachmentRecord(a) {
  if (!a) return null;
  return {
    id: a.id,
    ownerType: a.ownerType,
    ownerId: a.ownerId,
    kind: a.kind,
    originalName: a.originalName,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    checksum: a.checksum,
    uploadedById: a.uploadedById,
    uploadedBy: a.uploadedBy || null,
    createdAt: a.createdAt,
  };
}

async function getAttachmentLimits(tx, ownerType) {
  const key = ownerType === 'SALES_INVOICE' ? 'sales' : 'finance';
  const row = await tx.appSetting.findUnique({ where: { key } });
  const cfg = { ...(DEFAULT_SETTINGS[key] || {}), ...(row?.value || {}) };
  return {
    maxMb: Number(cfg.attachmentMaxMb || 10),
    maxCount: Number(cfg.maxAttachmentsPerDoc || 10),
  };
}

async function listAttachmentsForOwner(tx, ownerType, ownerId) {
  const rows = await tx.attachment.findMany({
    where: { ownerType, ownerId, deletedAt: null },
    include: { uploadedBy: { select: { id: true, userCode: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(serializeAttachmentRecord);
}

async function listAttachmentsMapForOwners(tx, ownerType, ownerIds = []) {
  const ids = [...new Set(ownerIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const rows = await tx.attachment.findMany({
    where: { ownerType, ownerId: { in: ids }, deletedAt: null },
    include: { uploadedBy: { select: { id: true, userCode: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });

  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.ownerId)) map.set(r.ownerId, []);
    map.get(r.ownerId).push(serializeAttachmentRecord(r));
  }
  return map;
}

/**
 * Uploads an attachment for a Sales Invoice / Receipt / Payment / Expense.
 * Multiple attachments are allowed even after APPROVAL; rejected/cancelled docs are blocked.
 */
async function uploadFinanceAttachment({
  ownerType,
  ownerId,
  docStatus,
  kind = 'payment_screenshot',
  file,
  actorUserId,
  ip = null,
  requestId = null,
}) {
  if (docStatus === 'CANCELLED' || docStatus === 'REJECTED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot attach files to a ${docStatus} ${ownerType}`);
  }

  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('VALIDATION_ERROR', 'File is required', [
      { field: 'file', message: 'Attach a valid JPG, JPEG, PNG, or PDF file' },
    ]);
  }

  const { maxMb, maxCount } = await getAttachmentLimits(prisma, ownerType);
  const maxBytes = Math.floor(maxMb * 1024 * 1024);
  if (file.buffer.length > maxBytes) {
    throw new AppError('PAYLOAD_TOO_LARGE', `Attachment exceeds maximum size of ${maxMb} MB`);
  }

  const existingCount = await prisma.attachment.count({
    where: { ownerType, ownerId, deletedAt: null },
  });
  if (existingCount >= maxCount) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Maximum of ${maxCount} attachments per document reached`,
      [{ field: 'file', message: `At most ${maxCount} attachments allowed` }]
    );
  }

  const signature = detectFileSignature(file.buffer, file.originalname);
  if (!signature || !ALLOWED_FINANCE_ATTACHMENT_EXTS.has(signature.ext)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Invalid or unsupported attachment file. Allowed actual types: JPG, JPEG, PNG, PDF',
      [{ field: 'file', message: 'File signature must be JPG, JPEG, PNG, or PDF' }]
    );
  }

  const created = await fileService.uploadFile({
    file,
    ownerType,
    ownerId,
    kind,
    actorUserId,
    ip,
    requestId,
  });

  return serializeAttachmentRecord(created);
}

/**
 * Deletes an attachment ONLY before approval (DRAFT, PENDING_APPROVAL, RETURNED).
 * Strictly refused after APPROVAL.
 */
async function deleteFinanceAttachment({
  ownerType,
  ownerId,
  docStatus,
  attId,
  actorUserId,
  ip = null,
  requestId = null,
}) {
  if (docStatus !== 'DRAFT' && docStatus !== 'PENDING_APPROVAL' && docStatus !== 'RETURNED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Attachments cannot be removed once ${ownerType} is ${docStatus}`
    );
  }

  const att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType, ownerId, deletedAt: null },
  });
  if (!att) {
    throw new AppError('NOT_FOUND', `Attachment not found on this ${ownerType}`);
  }

  const deleted = await fileService.softDeleteAttachment(attId, { actorUserId, ip, requestId });
  await logActivity(prisma, {
    userId: actorUserId,
    action: `${ownerType}_ATTACHMENT_REMOVED`,
    entityType: ownerType.toLowerCase(),
    entityId: ownerId,
    before: { attachmentId: att.id, originalName: att.originalName },
    ip,
    requestId,
  });

  return deleted;
}

async function getSignedAccessLinks({
  ownerType,
  ownerId,
  attId,
  routePrefix,
  actorUserId,
  ip = null,
  requestId = null,
}) {
  const att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType, ownerId, deletedAt: null },
  });
  if (!att) {
    throw new AppError('NOT_FOUND', `Attachment not found on this ${ownerType}`);
  }

  const previewToken = signPayload(
    { attachmentId: att.id, ownerType, ownerId, userId: actorUserId, mode: 'preview' },
    env.SIGNED_URL_SECRET,
    env.SIGNED_URL_TTL_SECONDS
  );
  const downloadToken = signPayload(
    { attachmentId: att.id, ownerType, ownerId, userId: actorUserId, mode: 'download' },
    env.SIGNED_URL_SECRET,
    env.SIGNED_URL_TTL_SECONDS
  );

  await logActivity(prisma, {
    userId: actorUserId,
    action: `${ownerType}_ATTACHMENT_URL_ISSUED`,
    entityType: ownerType.toLowerCase(),
    entityId: ownerId,
    after: { attachmentId: att.id, originalName: att.originalName },
    ip,
    requestId,
  });

  return {
    attachmentId: att.id,
    originalName: att.originalName,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    previewUrl: `${routePrefix}/${ownerId}/attachments/${att.id}/preview?token=${previewToken}`,
    downloadUrl: `${routePrefix}/${ownerId}/attachments/${att.id}/download?token=${downloadToken}`,
    expiresInSeconds: env.SIGNED_URL_TTL_SECONDS,
  };
}

/**
 * Serves attachment bytes securely with sandbox CSP, nosniff, private no-store cache headers,
 * optional short-lived HMAC token check, and mandatory activity logging.
 */
async function readAttachmentForDelivery({
  ownerType,
  ownerId,
  attId,
  mode = 'preview',
  token = null,
  actorUserId,
  ip = null,
  requestId = null,
}) {
  if (!token && !actorUserId) {
    throw new AppError('UNAUTHENTICATED', 'Authentication or signed link token is required');
  }

  if (token) {
    const payload = verifySignedPayload(token, env.SIGNED_URL_SECRET);
    if (!payload) {
      throw new AppError('UNAUTHENTICATED', 'Invalid attachment access signature');
    }
    if (payload.expired) {
      throw new AppError('UNAUTHENTICATED', 'Attachment signed link has expired');
    }
    if (
      payload.attachmentId !== attId
      || payload.ownerType !== ownerType
      || payload.ownerId !== ownerId
      || payload.mode !== mode
    ) {
      throw new AppError('FORBIDDEN', 'Signed link does not match this attachment or access mode');
    }
  }

  const att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType, ownerId, deletedAt: null },
  });
  if (!att) {
    throw new AppError('NOT_FOUND', `Attachment not found on this ${ownerType}`);
  }

  const driver = getStorageDriver();
  const buffer = await driver.readBuffer(att.storedKey, att.mimeType);

  await logActivity(prisma, {
    userId: actorUserId,
    action: mode === 'download' ? 'ATTACHMENT_DOWNLOADED' : 'ATTACHMENT_PREVIEWED',
    entityType: ownerType.toLowerCase(),
    entityId: ownerId,
    after: { attachmentId: att.id, originalName: att.originalName, mode },
    ip,
    requestId,
  });

  return { attachment: att, buffer };
}

function sendSecureAttachmentResponse(res, { attachment, buffer, mode = 'preview' }) {
  const safeFileName = String(attachment.originalName || 'attachment').replace(/["\r\n\\]/g, '_');
  const disposition = mode === 'download' ? 'attachment' : 'inline';

  res.setHeader('Content-Type', attachment.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeFileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(buffer);
}

module.exports = {
  serializeAttachmentRecord,
  listAttachmentsForOwner,
  listAttachmentsMapForOwners,
  uploadFinanceAttachment,
  deleteFinanceAttachment,
  getSignedAccessLinks,
  readAttachmentForDelivery,
  sendSecureAttachmentResponse,
};
