const approvalService = require('../services/approvals/approvalService');
const approvalPolicyService = require('../services/approvals/approvalPolicyService');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function getInbox(req, res) {
  const { items, meta } = await approvalService.getApprovalInbox(
    req.user.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, items, meta);
}

async function getInboxCount(req, res) {
  const data = await approvalService.getApprovalInboxCount(
    req.user.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, data);
}

async function getHistory(req, res) {
  const { items, meta } = await approvalService.getApprovalActionHistory(
    req.user.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, items, meta);
}

async function listPolicies(req, res) {
  const q = req.validatedQuery || req.query;
  const policies = await approvalPolicyService.listPolicies({
    entityType: q.entityType || null,
    isActive: q.isActive,
  });
  return sendSuccess(res, policies);
}

async function createPolicy(req, res) {
  const created = await approvalPolicyService.createPolicy(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updatePolicy(req, res) {
  const updated = await approvalPolicyService.updatePolicy(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deactivatePolicy(req, res) {
  const deactivated = await approvalPolicyService.deactivatePolicy(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, deactivated);
}

module.exports = {
  getInbox,
  getInboxCount,
  getHistory,
  listPolicies,
  createPolicy,
  updatePolicy,
  deactivatePolicy,
};
