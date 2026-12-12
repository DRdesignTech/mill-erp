const partyService = require('../services/party.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listParties(req, res) {
  const { items, meta } = await partyService.listParties(
    req.validatedQuery || req.query,
    req.allowedPartyTypes
  );
  return sendSuccess(res, items, meta);
}

async function createParty(req, res) {
  const created = await partyService.createParty(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function getParty(req, res) {
  const party = await partyService.getPartyById(req.params.id);
  return sendSuccess(res, party);
}

async function getPartySummary(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const summary = await partyService.getPartySummary(req.params.id, canViewUnmasked);
  return sendSuccess(res, summary);
}

async function updateParty(req, res) {
  const updated = await partyService.updateParty(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function activateParty(req, res) {
  const updated = await partyService.setPartyActive(req.params.id, true, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deactivateParty(req, res) {
  const updated = await partyService.setPartyActive(req.params.id, false, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function listPartyBanks(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const banks = await partyService.listPartyBanks(req.params.id, canViewUnmasked);
  return sendSuccess(res, banks);
}

async function createPartyBank(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const bank = await partyService.createPartyBank(req.params.id, req.body, {
    actorUserId: req.user.id,
    canViewUnmasked,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, bank);
}

async function updatePartyBank(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const bank = await partyService.updatePartyBank(req.params.id, req.params.bankId, req.body, {
    actorUserId: req.user.id,
    canViewUnmasked,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, bank);
}

async function makePrimaryPartyBank(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const bank = await partyService.makePrimaryPartyBank(req.params.id, req.params.bankId, {
    actorUserId: req.user.id,
    canViewUnmasked,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, bank);
}

async function activatePartyBank(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const bank = await partyService.activatePartyBank(req.params.id, req.params.bankId, {
    actorUserId: req.user.id,
    canViewUnmasked,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, bank);
}
async function deactivatePartyBank(req, res) {
  const canViewUnmasked = req.userPermissions?.has('vendors.sensitive') || false;
  const bank = await partyService.deactivatePartyBank(req.params.id, req.params.bankId, {
    actorUserId: req.user.id,
    canViewUnmasked,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, bank);
}

async function listPartyVehicles(req, res) {
  const vehicles = await partyService.listPartyVehicles(req.params.id);
  return sendSuccess(res, vehicles);
}

async function createPartyVehicle(req, res) {
  const vehicle = await partyService.createPartyVehicle(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, vehicle);
}

async function updatePartyVehicle(req, res) {
  const vehicle = await partyService.updatePartyVehicle(req.params.id, req.params.vehicleId, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, vehicle);
}

async function activatePartyVehicle(req, res) {
  const vehicle = await partyService.activatePartyVehicle(req.params.id, req.params.vehicleId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, vehicle);
}
async function deactivatePartyVehicle(req, res) {
  const vehicle = await partyService.deactivatePartyVehicle(req.params.id, req.params.vehicleId, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, vehicle);
}

module.exports = {
  listParties,
  createParty,
  getParty,
  getPartySummary,
  updateParty,
  activateParty,
  deactivateParty,
  listPartyBanks,
  createPartyBank,
  updatePartyBank,
  makePrimaryPartyBank,
  activatePartyBank,
  deactivatePartyBank,
  listPartyVehicles,
  createPartyVehicle,
  updatePartyVehicle,
  activatePartyVehicle,
  deactivatePartyVehicle,
};
