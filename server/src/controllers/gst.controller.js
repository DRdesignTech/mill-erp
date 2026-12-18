const { sendSuccess } = require('../utils/responses');
const gstReportService = require('../services/accounting/gstReportService');

async function getSalesRegister(req, res) {
  const { report, meta } = await gstReportService.getSalesRegister(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getPurchaseRegister(req, res) {
  const { report, meta } = await gstReportService.getPurchaseRegister(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getHsnSummary(req, res) {
  const data = await gstReportService.getHsnSummary(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getSummary(req, res) {
  const data = await gstReportService.getMonthlyGstSummary(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

module.exports = {
  getSalesRegister,
  getPurchaseRegister,
  getHsnSummary,
  getSummary,
};
