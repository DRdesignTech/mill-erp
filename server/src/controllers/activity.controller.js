const activityService = require('../services/activity.service');
const { sendSuccess } = require('../utils/responses');

async function listActivity(req, res) {
  const { items, meta } = await activityService.listActivityLogs(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

module.exports = {
  listActivity,
};
