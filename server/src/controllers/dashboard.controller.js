const dashboardService = require('../services/metrics/dashboardService');
const { sendSuccess } = require('../utils/responses');

async function getDashboard(req, res) {
  const data = await dashboardService.getDashboard(req.user, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getWidget(req, res) {
  const data = await dashboardService.getWidget(req.params.key, req.user, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getAnalytics(req, res) {
  const data = await dashboardService.getAnalytics(req.user, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

module.exports = {
  getDashboard,
  getWidget,
  getAnalytics,
};
