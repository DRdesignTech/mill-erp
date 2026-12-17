const settingsService = require('../services/settings.service');
const { sendSuccess } = require('../utils/responses');

async function getSettings(_req, res) {
  const data = await settingsService.getSettings();
  return sendSuccess(res, data);
}

async function updateSettings(req, res) {
  const updated = await settingsService.updateSettings(req.body, {
    actorUserId: req.user.id,
    actorRoleCode: req.user.roleCode,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

module.exports = {
  getSettings,
  updateSettings,
};
