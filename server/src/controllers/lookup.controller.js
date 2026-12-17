const lookupService = require('../services/lookup.service');
const { sendSuccess } = require('../utils/responses');

async function lookupParties(req, res) {
  const items = await lookupService.lookupParties(
    req.validatedQuery || req.query,
    req.allowedPartyTypes
  );
  return sendSuccess(res, items);
}

async function lookupProducts(req, res) {
  const items = await lookupService.lookupProducts(req.validatedQuery || req.query);
  return sendSuccess(res, items);
}

async function lookupWarehouses(_req, res) {
  const items = await lookupService.lookupWarehouses();
  return sendSuccess(res, items);
}

async function lookupVehicles(req, res) {
  const items = await lookupService.lookupVehicles(req.validatedQuery || req.query);
  return sendSuccess(res, items);
}

async function lookupVendorTypes(_req, res) {
  const items = await lookupService.lookupVendorTypes();
  return sendSuccess(res, items);
}

module.exports = {
  lookupParties,
  lookupProducts,
  lookupWarehouses,
  lookupVehicles,
  lookupVendorTypes,
};
