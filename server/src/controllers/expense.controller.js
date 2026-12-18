const expenseService = require('../services/finance/expenseService');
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

async function listCategories(req, res) {
  const rows = await expenseService.listCategories(req.validatedQuery || req.query);
  return sendSuccess(res, rows);
}

async function createCategory(req, res) {
  const created = await expenseService.createCategory(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateCategory(req, res) {
  const updated = await expenseService.updateCategory(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function createExpense(req, res) {
  const created = await expenseService.createExpense(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listExpenses(req, res) {
  const result = await expenseService.listExpenses(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getExpense(req, res) {
  const data = await expenseService.getExpenseById(req.params.id);
  return sendSuccess(res, data);
}

async function submitExpense(req, res) {
  const updated = await expenseService.submitExpense(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approveExpense(req, res) {
  const updated = await expenseService.actOnExpense(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectExpense(req, res) {
  const updated = await expenseService.actOnExpense(
    req.params.id,
    { action: 'REJECT', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function cancelExpense(req, res) {
  const canCancelApproved = Boolean(req.userPermissions && req.userPermissions.has('expenses.cancel'));
  const updated = await expenseService.cancelExpense(req.params.id, req.body, {
    actorUserId: req.user.id,
    canCancelApproved,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function getByCategoryReport(req, res) {
  const data = await expenseService.getExpenseByCategoryReport(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function uploadAttachment(req, res) {
  const att = await expenseService.uploadExpenseAttachment(req.params.id, req.file, {
    kind: req.body?.kind || 'expense_bill',
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, att);
}

async function deleteAttachment(req, res) {
  const result = await expenseService.deleteExpenseAttachment(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function getAttachmentUrls(req, res) {
  const urls = await expenseService.getExpenseAttachmentUrls(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, urls);
}

async function previewAttachment(req, res) {
  const { attachment, buffer } = await expenseService.readExpenseAttachment(req.params.id, req.params.attId, {
    mode: 'preview',
    token: req.query?.token || null,
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { attachment, buffer, mode: 'preview' });
}

async function downloadAttachment(req, res) {
  const { attachment, buffer } = await expenseService.readExpenseAttachment(req.params.id, req.params.attId, {
    mode: 'download',
    token: req.query?.token || null,
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return financeAttachmentService.sendSecureAttachmentResponse(res, { attachment, buffer, mode: 'download' });
}

module.exports = {
  listCategories,
  createCategory,
  updateCategory,
  createExpense,
  listExpenses,
  getExpense,
  submitExpense,
  approveExpense,
  rejectExpense,
  cancelExpense,
  getByCategoryReport,
  uploadAttachment,
  deleteAttachment,
  getAttachmentUrls,
  previewAttachment,
  downloadAttachment,
};
