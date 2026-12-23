const paymentService = require('../services/finance/paymentService');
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

async function createPayment(req, res) {
  const created = await paymentService.createPayment(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listPayments(req, res) {
  const result = await paymentService.listPayments(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getPayment(req, res) {
  const data = await paymentService.getPaymentById(req.params.id);
  return sendSuccess(res, data);
}

async function updatePayment(req, res) {
  const updated = await paymentService.updatePayment(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function submitPayment(req, res) {
  const updated = await paymentService.submitPayment(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approvePayment(req, res) {
  const updated = await paymentService.actOnPayment(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectPayment(req, res) {
  const updated = await paymentService.actOnPayment(
    req.params.id,
    { action: 'REJECT', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function cancelPayment(req, res) {
  const canCancelApproved = Boolean(req.userPermissions && req.userPermissions.has('payments.cancel'));
  const updated = await paymentService.cancelPayment(req.params.id, req.body, {
    actorUserId: req.user.id,
    canCancelApproved,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function allocatePayment(req, res) {
  const updated = await paymentService.allocatePayment(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deallocatePayment(req, res) {
  const updated = await paymentService.deallocatePayment(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function listPaymentsForPurchase(req, res) {
  const data = await paymentService.listPaymentsForPurchase(req.params.id);
  return sendSuccess(res, data);
}

async function recordPaymentForPurchase(req, res) {
  const created = await paymentService.recordPaymentForPurchase(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function uploadAttachment(req, res) {
  const att = await paymentService.uploadPaymentAttachment(req.params.id, req.file, {
    kind: req.body?.kind || 'payment_screenshot',
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, att);
}

async function deleteAttachment(req, res) {
  const result = await paymentService.deletePaymentAttachment(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function getAttachmentUrls(req, res) {
  const urls = await paymentService.getPaymentAttachmentUrls(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, urls);
}

async function previewAttachment(req, res) {
  const { attachment, buffer } = await paymentService.readPaymentAttachment(req.params.id, req.params.attId, {
    mode: 'preview',
    token: req.query?.token || null,
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { attachment, buffer, mode: 'preview' });
}

async function downloadAttachment(req, res) {
  const { attachment, buffer } = await paymentService.readPaymentAttachment(req.params.id, req.params.attId, {
    mode: 'download',
    token: req.query?.token || null,
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { attachment, buffer, mode: 'download' });
}

async function downloadPdf(req, res) {
  const { fileName, buffer } = await voucherPdfService.getPaymentVoucherPdf(req.params.id, {
    actorUserId: req.user.id,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(buffer);
}

module.exports = {
  createPayment,
  listPayments,
  getPayment,
  updatePayment,
  submitPayment,
  approvePayment,
  rejectPayment,
  cancelPayment,
  allocatePayment,
  deallocatePayment,
  listPaymentsForPurchase,
  recordPaymentForPurchase,
  uploadAttachment,
  deleteAttachment,
  getAttachmentUrls,
  previewAttachment,
  downloadAttachment,
  downloadPdf,
};
