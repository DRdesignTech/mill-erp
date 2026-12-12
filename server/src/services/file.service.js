const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const { sha256Hex } = require('../utils/crypto');
const { sanitizeOriginalName, detectFileSignature } = require('../utils/filenames');
const { scanFileBuffer } = require('../lib/virusScanner');
const { getStorageDriver } = require('../lib/storage/storageFactory');
const { logActivity } = require('./activity.service');

function sanitizeMetaField(value, fallback, maxLen) {
  const cleaned = String(value || fallback)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

async function uploadFile({ file, ownerType = 'general', ownerId = 'unassigned', kind = 'other', actorUserId, ip = null, requestId = null }) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('VALIDATION_ERROR', 'File is required', [
      { field: 'file', message: 'Attach a valid file' },
    ]);
  }

  const signature = detectFileSignature(file.buffer, file.originalname);
  if (!signature) {
    throw new AppError('VALIDATION_ERROR', 'Unsupported or invalid file signature. Allowed: JPG, JPEG, PNG, PDF, XLSX, XLS, CSV', [
      { field: 'file', message: 'Invalid file type or mismatched file signature' },
    ]);
  }

  const scanResult = await scanFileBuffer(file.buffer, {
    originalName: file.originalname,
    mimeType: signature.mimeType,
  });
  if (!scanResult || !scanResult.clean) {
    throw new AppError('VALIDATION_ERROR', 'File failed security scan', [
      { field: 'file', message: 'Malware scan rejected this file' },
    ]);
  }

  const checksum = sha256Hex(file.buffer);
  const driver = getStorageDriver();
  const { storedKey, url = null } = await driver.save({
    buffer: file.buffer,
    ext: signature.ext,
    mimeType: signature.mimeType,
  });

  try {
    const attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.attachment.create({
        data: {
          ownerType: sanitizeMetaField(ownerType, 'general', 60),
          ownerId: sanitizeMetaField(ownerId, 'unassigned', 80),
          kind: sanitizeMetaField(kind, 'other', 60),
          originalName: sanitizeOriginalName(file.originalname),
          storedKey,
          url,
          mimeType: signature.mimeType,
          sizeBytes: file.buffer.length,
          checksum,
          uploadedById: actorUserId,
        },
      });

      await logActivity(tx, {
        userId: actorUserId,
        action: 'FILE_UPLOADED',
        entityType: 'attachment',
        entityId: created.id,
        after: {
          originalName: created.originalName,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          ownerType: created.ownerType,
          ownerId: created.ownerId,
          kind: created.kind,
        },
        ip,
        requestId,
      });

      return created;
    });

    return attachment;
  } catch (err) {
    await driver.remove(storedKey).catch(() => {});
    throw err;
  }
}

async function getAttachmentById(id) {
  const attachment = await prisma.attachment.findFirst({
    where: { id, deletedAt: null },
    include: {
      uploadedBy: {
        select: { id: true, userCode: true, name: true },
      },
    },
  });
  if (!attachment) {
    throw new AppError('NOT_FOUND', 'File not found');
  }
  return attachment;
}

async function getSignedDownloadUrl(id) {
  const attachment = await getAttachmentById(id);
  const driver = getStorageDriver();
  const signed = driver.getSignedUrl(attachment);
  return {
    attachmentId: attachment.id,
    originalName: attachment.originalName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    ...signed,
  };
}

async function downloadBySignedToken(token) {
  const driver = getStorageDriver();
  const payload = driver.verifyDownloadToken(token);
  const attachment = await prisma.attachment.findFirst({
    where: {
      id: payload.attachmentId,
      storedKey: payload.storedKey,
      deletedAt: null,
    },
  });
  if (!attachment) {
    throw new AppError('NOT_FOUND', 'File not found or has been deleted');
  }
  const buffer = await driver.readBuffer(attachment.storedKey);
  return { attachment, buffer };
}

async function softDeleteAttachment(id, { actorUserId, ip = null, requestId = null }) {
  const existing = await prisma.attachment.findFirst({
    where: { id, deletedAt: null },
  });
  if (!existing) {
    throw new AppError('NOT_FOUND', 'File not found');
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const updated = await tx.attachment.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    await logActivity(tx, {
      userId: actorUserId,
      action: 'FILE_DELETED',
      entityType: 'attachment',
      entityId: existing.id,
      before: { originalName: existing.originalName, deletedAt: null },
      after: { deletedAt: updated.deletedAt },
      ip,
      requestId,
    });

    return updated;
  });

  return deleted;
}

module.exports = {
  uploadFile,
  getAttachmentById,
  getSignedDownloadUrl,
  downloadBySignedToken,
  softDeleteAttachment,
};
