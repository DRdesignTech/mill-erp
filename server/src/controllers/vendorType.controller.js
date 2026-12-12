const vendorTypeService = require('../services/vendorType.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listVendorTypes(req, res) {
  const { items, meta } = await vendorTypeService.listVendorTypes(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function createVendorType(req, res) {
  const created = await vendorTypeService.createVendorType(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateVendorType(req, res) {
  const updated = await vendorTypeService.updateVendorType(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

module.exports = {
  listVendorTypes,
  createVendorType,
  updateVendorType,
};
