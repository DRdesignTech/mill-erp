const purchaseService = require('../services/purchases/purchaseService');
const purchaseAttachmentService = require('../services/purchases/purchaseAttachmentService');
const { sendSuccess, sendCreated } = require('../utils/responses');

function callerContext(req) {
  const perms = req.userPermissions;
  const canViewAll = perms ? perms.has('purchases.view.all') : false;
  const canEditDraft = perms ? (perms.has('purchases.update') || perms.has('purchases.edit')) : false;
  const canCancelApproved = perms ? perms.has('purchases.cancel') : false;
  return {
    userId: req.user.id,
    actorUserId: req.user.id,
    canViewAll,
    canEditDraft,
    canCancelApproved,
    ip: req.ip,
    requestId: req.requestId,
  };
}

async function calculatePurchase(req, res) {
  const result = await purchaseService.calculateDryRun(req.body);
  return sendSuccess(res, result);
}

async function createPurchase(req, res) {
  const created = await purchaseService.createPurchase(req.body, callerContext(req));
  return sendCreated(res, created);
}

async function listPurchases(req, res) {
  const { items, meta } = await purchaseService.listPurchases(req.validatedQuery || req.query, callerContext(req));
  return sendSuccess(res, items, meta);
}

async function getPurchase(req, res) {
  const purchase = await purchaseService.getPurchaseById(req.params.id, callerContext(req));
  return sendSuccess(res, purchase);
}

async function updatePurchase(req, res) {
  const updated = await purchaseService.updatePurchase(req.params.id, req.body, callerContext(req));
  return sendSuccess(res, updated);
}

async function submitPurchase(req, res) {
  const submitted = await purchaseService.submitPurchase(req.params.id, req.body || {}, callerContext(req));
  return sendSuccess(res, submitted);
}

async function approvePurchase(req, res) {
  const approved = await purchaseService.actOnPurchase(
    req.params.id,
    {
      action: 'APPROVE',
      comment: req.body?.comment || null,
      expectedLevelNo: req.body?.expectedLevelNo ?? null,
    },
    callerContext(req)
  );
  return sendSuccess(res, approved);
}

async function rejectPurchase(req, res) {
  const rejected = await purchaseService.actOnPurchase(
    req.params.id,
    {
      action: 'REJECT',
      comment: req.body?.comment,
      expectedLevelNo: req.body?.expectedLevelNo ?? null,
    },
    callerContext(req)
  );
  return sendSuccess(res, rejected);
}

async function returnPurchaseForChanges(req, res) {
  const returned = await purchaseService.actOnPurchase(
    req.params.id,
    {
      action: 'RETURN',
      comment: req.body?.comment,
      expectedLevelNo: req.body?.expectedLevelNo ?? null,
    },
    callerContext(req)
  );
  return sendSuccess(res, returned);
}

async function cancelPurchase(req, res) {
  const cancelled = await purchaseService.cancelPurchase(
    req.params.id,
    { reason: req.body?.reason, reversalDate: req.body?.reversalDate || null },
    callerContext(req)
  );
  return sendSuccess(res, cancelled);
}

async function clonePurchase(req, res) {
  const cloned = await purchaseService.clonePurchase(req.params.id, callerContext(req));
  return sendCreated(res, cloned);
}

async function getPurchaseSummary(req, res) {
  const ctx = callerContext(req);
  const summary = await purchaseService.getPurchaseSummary({
    ...ctx,
    scope: (req.validatedQuery || req.query).scope,
  });
  return sendSuccess(res, summary);
}

async function getVendorPurchaseHistory(req, res) {
  const result = await purchaseService.getVendorPurchaseHistory(
    req.params.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, { summary: result.summary, items: result.items }, result.meta);
}

async function getProductPurchaseHistory(req, res) {
  const result = await purchaseService.getProductPurchaseHistory(
    req.params.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, { summary: result.summary, items: result.items }, result.meta);
}

async function uploadAttachment(req, res) {
  const uploaded = await purchaseAttachmentService.uploadPurchaseAttachment(
    req.params.id,
    req.file,
    { kind: req.body?.kind || 'vendor_bill', ...callerContext(req) }
  );
  return sendCreated(res, uploaded);
}

async function deleteAttachment(req, res) {
  const deleted = await purchaseAttachmentService.deletePurchaseAttachment(
    req.params.id,
    req.params.attId,
    callerContext(req)
  );
  return sendSuccess(res, deleted);
}

async function downloadAttachmentSignedUrl(req, res) {
  const signed = await purchaseAttachmentService.getPurchaseAttachmentSignedUrl(
    req.params.id,
    req.params.attId,
    callerContext(req)
  );
  return sendSuccess(res, signed);
}

module.exports = {
  calculatePurchase,
  createPurchase,
  listPurchases,
  getPurchase,
  updatePurchase,
  submitPurchase,
  approvePurchase,
  rejectPurchase,
  returnPurchaseForChanges,
  cancelPurchase,
  clonePurchase,
  getPurchaseSummary,
  getVendorPurchaseHistory,
  getProductPurchaseHistory,
  uploadAttachment,
  deleteAttachment,
  downloadAttachmentSignedUrl,
};
