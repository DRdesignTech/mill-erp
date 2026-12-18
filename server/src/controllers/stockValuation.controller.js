const { sendSuccess } = require('../utils/responses');
const stockValuationService = require('../services/inventory/stockValuationService');

async function suggest(req, res) {
  const data = await stockValuationService.suggestStockValuation(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function create(req, res) {
  const data = await stockValuationService.createStockValuation(req.validatedBody || req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data, undefined, 201);
}

async function list(req, res) {
  const { items, meta } = await stockValuationService.listStockValuations(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getById(req, res) {
  const { id } = req.validatedParams || req.params;
  const data = await stockValuationService.getStockValuationById(id);
  return sendSuccess(res, data);
}

module.exports = {
  suggest,
  create,
  list,
  getById,
};
