const adjustmentNoteService = require('../services/finance/adjustmentNoteService');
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

async function createNote(req, res) {
  const created = await adjustmentNoteService.createNote(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listNotes(req, res) {
  const result = await adjustmentNoteService.listNotes(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getNote(req, res) {
  const data = await adjustmentNoteService.getNoteById(req.params.id);
  return sendSuccess(res, data);
}

async function submitNote(req, res) {
  const updated = await adjustmentNoteService.submitNote(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approveNote(req, res) {
  const updated = await adjustmentNoteService.actOnNote(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectNote(req, res) {
  const updated = await adjustmentNoteService.actOnNote(
    req.params.id,
    { action: 'REJECT', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo ?? null },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function allocateNote(req, res) {
  const updated = await adjustmentNoteService.allocateNote(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function cancelNote(req, res) {
  const canCancelApproved = Boolean(
    req.userPermissions && (req.userPermissions.has('notes.approve') || req.userPermissions.has('sales.cancel'))
  );
  const updated = await adjustmentNoteService.cancelNote(req.params.id, req.body, {
    actorUserId: req.user.id,
    canCancelApproved,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function getWeightDifferencePrefill(req, res) {
  const data = await adjustmentNoteService.getPurchaseWeightDifferencePrefill(req.params.id);
  return sendSuccess(res, data);
}

module.exports = {
  createNote,
  listNotes,
  getNote,
  submitNote,
  approveNote,
  rejectNote,
  allocateNote,
  cancelNote,
  getWeightDifferencePrefill,
};
