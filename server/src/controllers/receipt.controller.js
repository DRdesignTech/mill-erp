const receiptService = require('../services/finance/receiptService');
const voucherPdfService = require('../services/finance/voucherPdfService');
const financeAttachmentService = require('../services/finance/financeAttachmentService');
const { sendSuccess, sendCreated } = require('../utils/responses');

function sendList(res, result) {
  const totalPages = Math.max(1, Math.ceil((result.total || 0) / (result.pageSize || 25)));
  return sendSuccess(res, result.items, {
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages,
  });
}

function hasViewAllReceipts(req) {
  const perms = req.userPermissions;
  return Boolean(perms && (perms.has('receipts.view.all') || perms.has('receipts.create')));
}

async function createReceipt(req, res) {
  const created = await receiptService.createReceipt(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listReceipts(req, res) {
  const result = await receiptService.listReceipts(req.validatedQuery || req.query, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllReceipts(req),
  });
  return sendList(res, result);
}

async function getReceipt(req, res) {
  const data = await receiptService.getReceiptById(req.params.id);
  return sendSuccess(res, data);
}

async function updateReceipt(req, res) {
  const updated = await receiptService.updateReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function submitReceipt(req, res) {
  const updated = await receiptService.submitReceipt(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approveReceipt(req, res) {
  const updated = await receiptService.actOnReceipt(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectReceipt(req, res) {
  const updated = await receiptService.actOnReceipt(
    req.params.id,
    { action: 'REJECT', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function cancelReceipt(req, res) {
  const updated = await receiptService.cancelReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function allocateReceipt(req, res) {
  const updated = await receiptService.allocateReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deallocateReceipt(req, res) {
  const updated = await receiptService.deallocateReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function uploadAttachment(req, res) {
  const data = await receiptService.uploadReceiptAttachment(req.params.id, req.file, {
    kind: req.body?.kind || 'payment_screenshot',
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, data);
}

async function deleteAttachment(req, res) {
  const data = await receiptService.deleteReceiptAttachment(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function getAttachmentUrls(req, res) {
  const data = await receiptService.getReceiptAttachmentSignedUrls(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function previewAttachment(req, res) {
  const result = await receiptService.readReceiptAttachment(req.params.id, req.params.attId, {
    mode: 'preview',
    token: req.query?.token || null,
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { ...result, mode: 'preview' });
}

async function downloadAttachment(req, res) {
  const result = await receiptService.readReceiptAttachment(req.params.id, req.params.attId, {
    mode: 'download',
    token: req.query?.token || null,
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { ...result, mode: 'download' });
}

async function downloadPdf(req, res) {
  const { fileName, buffer } = await voucherPdfService.getReceiptVoucherPdf(req.params.id, {
    actorUserId: req.user.id,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(buffer);
}

module.exports = {
  createReceipt,
  listReceipts,
  getReceipt,
  updateReceipt,
  submitReceipt,
  approveReceipt,
  rejectReceipt,
  cancelReceipt,
  allocateReceipt,
  deallocateReceipt,
  uploadAttachment,
  deleteAttachment,
  getAttachmentUrls,
  previewAttachment,
  downloadAttachment,
  downloadPdf,
};
