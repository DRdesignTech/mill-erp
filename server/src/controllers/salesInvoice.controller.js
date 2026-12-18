const salesInvoiceService = require('../services/sales/salesInvoiceService');
const receiptService = require('../services/finance/receiptService');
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

function hasViewAllInvoices(req) {
  const perms = req.userPermissions;
  return Boolean(perms && perms.has('sales.invoice.view.all'));
}

async function calculate(req, res) {
  const data = await salesInvoiceService.calculateDryRun(req.body);
  return sendSuccess(res, data);
}

async function createInvoice(req, res) {
  const created = await salesInvoiceService.createSalesInvoice(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listInvoices(req, res) {
  const result = await salesInvoiceService.listSalesInvoices(req.validatedQuery || req.query, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
  });
  return sendList(res, result);
}

async function getInvoice(req, res) {
  const data = await salesInvoiceService.getSalesInvoiceById(req.params.id, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
  });
  return sendSuccess(res, data);
}

async function updateInvoice(req, res) {
  const updated = await salesInvoiceService.updateSalesInvoice(req.params.id, req.body, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function submitInvoice(req, res) {
  const updated = await salesInvoiceService.submitSalesInvoice(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    canOverrideCreditLimit: Boolean(req.userPermissions?.has('sales.creditlimit.override')),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

function actInvoice(action) {
  return async (req, res) => {
    const updated = await salesInvoiceService.actOnSalesInvoice(
      req.params.id,
      {
        action,
        comment: req.body?.comment || null,
        expectedLevelNo: req.body?.expectedLevelNo ?? null,
        overrideCreditLimit: Boolean(req.body?.overrideCreditLimit),
        overrideReason: req.body?.overrideReason || null,
      },
      {
        actorUserId: req.user.id,
        canOverrideCreditLimit: Boolean(req.userPermissions?.has('sales.creditlimit.override')),
        ip: req.ip,
        requestId: req.requestId,
      }
    );
    return sendSuccess(res, updated);
  };
}

async function cancelInvoice(req, res) {
  const perms = req.userPermissions;
  const updated = await salesInvoiceService.cancelSalesInvoice(req.params.id, req.body, {
    actorUserId: req.user.id,
    canCancelApproved: Boolean(perms && (perms.has('sales.invoice.cancel') || perms.has('sales.cancel'))),
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function cloneInvoice(req, res) {
  const created = await salesInvoiceService.cloneSalesInvoice(req.params.id, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function downloadPdf(req, res) {
  const pageSize = req.validatedQuery?.pageSize || req.query?.pageSize || 'A4';
  const { buffer, fileName } = await salesInvoiceService.getInvoicePdfBufferForDownload(req.params.id, {
    pageSize,
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(buffer);
}

async function createShare(req, res) {
  const publicBaseUrl = `${req.protocol}://${req.get('host')}`;
  const data = await salesInvoiceService.createShareLink(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    publicBaseUrl,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, data);
}

async function revokeShare(req, res) {
  const data = await salesInvoiceService.revokeShareLink(req.params.id, req.params.linkId, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function downloadPublicShare(req, res) {
  const { buffer, fileName } = await salesInvoiceService.downloadPublicSharedInvoicePdf(req.params.token, {
    ip: req.ip,
    requestId: req.requestId,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(buffer);
}

async function listPayments(req, res) {
  const data = await salesInvoiceService.listInvoicePayments(req.params.id, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
  });
  return sendSuccess(res, data);
}

async function recordPayment(req, res) {
  const data = await receiptService.recordInvoicePaymentReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, data);
}

async function uploadAttachment(req, res) {
  const data = await salesInvoiceService.uploadInvoiceAttachment(req.params.id, req.file, {
    kind: req.body?.kind || 'supporting_doc',
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, data);
}

async function deleteAttachment(req, res) {
  const data = await salesInvoiceService.deleteInvoiceAttachment(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function getAttachmentUrls(req, res) {
  const data = await salesInvoiceService.getInvoiceAttachmentSignedUrls(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function previewAttachment(req, res) {
  const result = await salesInvoiceService.readInvoiceAttachment(req.params.id, req.params.attId, {
    mode: 'preview',
    token: req.query?.token || null,
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { ...result, mode: 'preview' });
}

async function downloadAttachment(req, res) {
  const result = await salesInvoiceService.readInvoiceAttachment(req.params.id, req.params.attId, {
    mode: 'download',
    token: req.query?.token || null,
    actorUserId: req.user.id,
    canViewAll: hasViewAllInvoices(req),
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { ...result, mode: 'download' });
}

module.exports = {
  calculate,
  createInvoice,
  listInvoices,
  getInvoice,
  updateInvoice,
  submitInvoice,
  approveInvoice: actInvoice('APPROVE'),
  rejectInvoice: actInvoice('REJECT'),
  returnInvoice: actInvoice('RETURN'),
  cancelInvoice,
  cloneInvoice,
  downloadPdf,
  createShare,
  revokeShare,
  downloadPublicShare,
  listPayments,
  recordPayment,
  uploadAttachment,
  deleteAttachment,
  getAttachmentUrls,
  previewAttachment,
  downloadAttachment,
};
