const { prisma } = require('../../lib/prisma');
const { AppError } = require('../../utils/errors');
const { detectFileSignature } = require('../../utils/filenames');
const fileService = require('../file.service');
const { logActivity } = require('../activity.service');
const { getPurchaseAndApprovalSettings } = require('./purchaseHelpers');

const ALLOWED_PURCHASE_ATTACHMENT_EXTS = new Set(['pdf', 'jpg', 'png']);

function assertScopeForPurchase(purchase, { canViewAll = true, actorUserId }) {
  if (!canViewAll && purchase.createdById !== actorUserId) {
    throw new AppError('FORBIDDEN', 'You can only access attachments for purchases you created');
  }
}

async function uploadPurchaseAttachment(
  purchaseId,
  file,
  { kind = 'vendor_bill', actorUserId, canViewAll = true, ip = null, requestId = null }
) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, status: true, createdById: true, voucherNumber: true },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  assertScopeForPurchase(purchase, { canViewAll, actorUserId });

  if (purchase.status === 'CANCELLED' || purchase.status === 'REJECTED') {
    throw new AppError('INVALID_STATE_TRANSITION', `Cannot attach files to a ${purchase.status} purchase`);
  }

  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new AppError('VALIDATION_ERROR', 'File is required', [
      { field: 'file', message: 'Attach a valid PDF, JPG, JPEG, or PNG file' },
    ]);
  }

  const settings = await getPurchaseAndApprovalSettings(prisma);
  const maxMb = Number(settings.purchase.attachmentMaxMb || 10);
  const maxBytes = Math.floor(maxMb * 1024 * 1024);
  if (file.buffer.length > maxBytes) {
    throw new AppError('PAYLOAD_TOO_LARGE', `Attachment exceeds maximum size of ${maxMb} MB`);
  }

  const signature = detectFileSignature(file.buffer, file.originalname);
  if (!signature || !ALLOWED_PURCHASE_ATTACHMENT_EXTS.has(signature.ext)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Invalid or unsupported bill file. Allowed actual types: PDF, JPG, JPEG, PNG',
      [{ field: 'file', message: 'Real file content must be PDF, JPG, JPEG, or PNG' }]
    );
  }

  return fileService.uploadFile({
    file,
    ownerType: 'PURCHASE',
    ownerId: purchaseId,
    kind: kind || 'vendor_bill',
    actorUserId,
    ip,
    requestId,
  });
}

async function deletePurchaseAttachment(
  purchaseId,
  attId,
  { actorUserId, canViewAll = true, ip = null, requestId = null }
) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, status: true, createdById: true },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  assertScopeForPurchase(purchase, { canViewAll, actorUserId });

  if (purchase.status !== 'DRAFT' && purchase.status !== 'RETURNED') {
    throw new AppError(
      'INVALID_STATE_TRANSITION',
      `Attachments can only be removed while purchase is DRAFT or RETURNED (current status: ${purchase.status})`
    );
  }

  const att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType: 'PURCHASE', ownerId: purchaseId, deletedAt: null },
  });
  if (!att) {
    throw new AppError('NOT_FOUND', 'Attachment not found on this purchase');
  }

  const deleted = await fileService.softDeleteAttachment(attId, { actorUserId, ip, requestId });
  await logActivity(prisma, {
    userId: actorUserId,
    action: 'PURCHASE_ATTACHMENT_REMOVED',
    entityType: 'purchase',
    entityId: purchaseId,
    before: { attachmentId: att.id, originalName: att.originalName },
    ip,
    requestId,
  });

  return deleted;
}

async function getPurchaseAttachmentSignedUrl(purchaseId, attId, { actorUserId, canViewAll = true }) {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, createdById: true },
  });
  if (!purchase) {
    throw new AppError('NOT_FOUND', 'Purchase voucher not found');
  }
  assertScopeForPurchase(purchase, { canViewAll, actorUserId });

  let att = await prisma.attachment.findFirst({
    where: { id: attId, ownerType: 'PURCHASE', ownerId: purchaseId, deletedAt: null },
  });

  // Also allow downloading the source Excel/CSV attachment linked via M4 purchase import
  if (!att) {
    const linkedGroup = await prisma.purchaseImportGroup.findFirst({
      where: { purchaseId },
      include: { file: { select: { attachmentId: true } } },
    });
    if (linkedGroup?.file?.attachmentId === attId) {
      att = await prisma.attachment.findFirst({
        where: { id: attId, deletedAt: null },
      });
    }
  }

  if (!att) {
    throw new AppError('NOT_FOUND', 'Attachment not found on this purchase');
  }

  return fileService.getSignedDownloadUrl(att.id);
}

module.exports = {
  uploadPurchaseAttachment,
  deletePurchaseAttachment,
  getPurchaseAttachmentSignedUrl,
};
