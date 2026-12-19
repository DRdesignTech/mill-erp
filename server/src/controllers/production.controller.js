const productionService = require('../services/inventory/productionService');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listBatches(req, res) {
  const { items, meta } = await productionService.listProductionBatches(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getBatch(req, res) {
  const item = await productionService.getProductionBatchById(req.params.id);
  return sendSuccess(res, item);
}

async function createBatch(req, res) {
  const created = await productionService.createProductionBatch(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

module.exports = {
  listBatches,
  getBatch,
  createBatch,
};
