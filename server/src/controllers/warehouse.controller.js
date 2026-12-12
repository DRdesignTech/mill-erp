const warehouseService = require('../services/warehouse.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listWarehouses(req, res) {
  const { items, meta } = await warehouseService.listWarehouses(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function createWarehouse(req, res) {
  const created = await warehouseService.createWarehouse(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateWarehouse(req, res) {
  const updated = await warehouseService.updateWarehouse(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function makeDefaultWarehouse(req, res) {
  const updated = await warehouseService.makeDefaultWarehouse(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function activateWarehouse(req, res) {
  const updated = await warehouseService.setWarehouseActive(req.params.id, true, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deactivateWarehouse(req, res) {
  const updated = await warehouseService.setWarehouseActive(req.params.id, false, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

module.exports = {
  listWarehouses,
  createWarehouse,
  updateWarehouse,
  makeDefaultWarehouse,
  activateWarehouse,
  deactivateWarehouse,
};
