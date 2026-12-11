const healthService = require('../services/health.service');
const { sendSuccess } = require('../utils/responses');

function liveness(_req, res) {
  return sendSuccess(res, healthService.getLiveness());
}

async function readiness(_req, res) {
  const data = await healthService.getReadiness();
  return sendSuccess(res, data);
}

module.exports = {
  liveness,
  readiness,
};
