const notificationService = require('../services/notifications/notificationService');
const { sendSuccess } = require('../utils/responses');

async function list(req, res) {
  const { items, meta } = await notificationService.listNotifications(req.user.id, req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function count(req, res) {
  const data = await notificationService.getUnreadCounts(req.user.id);
  return sendSuccess(res, data);
}

async function markRead(req, res) {
  const data = await notificationService.markAsRead(req.user.id, req.params.id);
  return sendSuccess(res, data);
}

async function markAllRead(req, res) {
  const data = await notificationService.markAllRead(req.user.id, req.body?.category || null);
  return sendSuccess(res, data);
}

async function dismiss(req, res) {
  const data = await notificationService.dismissNotification(req.user.id, req.params.id);
  return sendSuccess(res, data);
}

async function getPreferences(req, res) {
  const data = await notificationService.getPreferences(req.user.id);
  return sendSuccess(res, data);
}

async function updatePreferences(req, res) {
  const data = await notificationService.updatePreferences(req.user.id, req.body.preferences, {
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function listRules(_req, res) {
  const data = await notificationService.listRules();
  return sendSuccess(res, data);
}

async function updateRule(req, res) {
  const data = await notificationService.updateRule(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

module.exports = {
  list,
  count,
  markRead,
  markAllRead,
  dismiss,
  getPreferences,
  updatePreferences,
  listRules,
  updateRule,
};
