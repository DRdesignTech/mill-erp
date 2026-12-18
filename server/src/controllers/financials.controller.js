const { sendSuccess } = require('../utils/responses');
const financialStatementsService = require('../services/accounting/financialStatementsService');

async function getProfitAndLoss(req, res) {
  const data = await financialStatementsService.getProfitAndLoss(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getProfitAndLossDrilldown(req, res) {
  const { report, meta } = await financialStatementsService.getProfitAndLossLineDrilldown(req.validatedQuery || req.query);
  return sendSuccess(res, report, meta);
}

async function getBalanceSheet(req, res) {
  const data = await financialStatementsService.getBalanceSheet(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

module.exports = {
  getProfitAndLoss,
  getProfitAndLossDrilldown,
  getBalanceSheet,
};
