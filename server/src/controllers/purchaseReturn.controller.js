const purchaseReturnService = require('../services/purchases/purchaseReturnService');
const { sendSuccess, sendCreated } = require('../utils/responses');

function callerContext(req) {
  const perms = req.userPermissions;
  const canViewAll = perms ? perms.has('purchases.view.all') : false;
  const canEditDraft = perms ? perms.has('purchases.return.create') : false;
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

async function getReturnablePurchaseDetails(req, res) {
  const excludeReturnId = typeof req.query.excludeReturnId === 'string' && req.query.excludeReturnId.trim()
    ? req.query.excludeReturnId.trim()
    : null;
  const data = await purchaseReturnService.getReturnablePurchaseDetails(req.params.purchaseId, { excludeReturnId });
  res.json({ data });
}

async function createPurchaseReturn(req, res) {
  const created = await purchaseReturnService.createPurchaseReturn(req.body, callerContext(req));
  return sendCreated(res, created);
}

async function listPurchaseReturns(req, res) {
  const { items, meta } = await purchaseReturnService.listPurchaseReturns(
    req.validatedQuery || req.query,
    callerContext(req)
  );
  return sendSuccess(res, items, meta);
}

async function getPurchaseReturn(req, res) {
  const item = await purchaseReturnService.getPurchaseReturnById(req.params.id, callerContext(req));
  return sendSuccess(res, item);
}

async function updatePurchaseReturn(req, res) {
  const updated = await purchaseReturnService.updatePurchaseReturn(
    req.params.id,
    req.body,
    callerContext(req)
  );
  return sendSuccess(res, updated);
}

async function submitPurchaseReturn(req, res) {
  const submitted = await purchaseReturnService.submitPurchaseReturn(
    req.params.id,
    req.body || {},
    callerContext(req)
  );
  return sendSuccess(res, submitted);
}

async function approvePurchaseReturn(req, res) {
  const approved = await purchaseReturnService.actOnPurchaseReturn(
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

async function rejectPurchaseReturn(req, res) {
  const rejected = await purchaseReturnService.actOnPurchaseReturn(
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

async function returnPurchaseReturnForChanges(req, res) {
  const returned = await purchaseReturnService.actOnPurchaseReturn(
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

async function cancelPurchaseReturn(req, res) {
  const cancelled = await purchaseReturnService.cancelPurchaseReturn(
    req.params.id,
    { reason: req.body?.reason, reversalDate: req.body?.reversalDate || null },
    callerContext(req)
  );
  return sendSuccess(res, cancelled);
}

module.exports = {
  getReturnablePurchaseDetails,
  createPurchaseReturn,
  listPurchaseReturns,
  getPurchaseReturn,
  updatePurchaseReturn,
  submitPurchaseReturn,
  approvePurchaseReturn,
  rejectPurchaseReturn,
  returnPurchaseReturnForChanges,
  cancelPurchaseReturn,
};
