const salesReturnService = require('../services/sales/salesReturnService');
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

async function getReturnableInvoiceDetails(req, res) {
  const data = await salesReturnService.getReturnableInvoiceDetails(req.params.invoiceId);
  return sendSuccess(res, data);
}

async function createSalesReturn(req, res) {
  const created = await salesReturnService.createSalesReturn(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listSalesReturns(req, res) {
  const result = await salesReturnService.listSalesReturns(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getSalesReturn(req, res) {
  const data = await salesReturnService.getSalesReturnById(req.params.id);
  return sendSuccess(res, data);
}

async function submitSalesReturn(req, res) {
  const updated = await salesReturnService.submitSalesReturn(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approveSalesReturn(req, res) {
  const updated = await salesReturnService.actOnSalesReturn(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectSalesReturn(req, res) {
  const updated = await salesReturnService.actOnSalesReturn(
    req.params.id,
    { action: 'REJECT', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function cancelSalesReturn(req, res) {
  const canCancelApproved = Boolean(
    req.userPermissions && (req.userPermissions.has('sales.return.approve') || req.userPermissions.has('sales.cancel'))
  );
  const updated = await salesReturnService.cancelSalesReturn(req.params.id, req.body, {
    actorUserId: req.user.id,
    canCancelApproved,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

module.exports = {
  getReturnableInvoiceDetails,
  createSalesReturn,
  listSalesReturns,
  getSalesReturn,
  submitSalesReturn,
  approveSalesReturn,
  rejectSalesReturn,
  cancelSalesReturn,
};
