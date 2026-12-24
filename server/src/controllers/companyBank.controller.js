const companyBankService = require('../services/companyBank.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listCompanyBankAccounts(req, res) {
  const { items, meta } = await companyBankService.listCompanyBankAccounts(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function createCompanyBankAccount(req, res) {
  const created = await companyBankService.createCompanyBankAccount(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function updateCompanyBankAccount(req, res) {
  const updated = await companyBankService.updateCompanyBankAccount(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function makeDefaultCompanyBankAccount(req, res) {
  const updated = await companyBankService.makeDefaultCompanyBankAccount(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function activateCompanyBankAccount(req, res) {
  const updated = await companyBankService.setCompanyBankActive(req.params.id, true, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}
async function deactivateCompanyBankAccount(req, res) {
  const updated = await companyBankService.setCompanyBankActive(req.params.id, false, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function deleteCompanyBankAccount(req, res) {
  const result = await companyBankService.deleteCompanyBankAccount(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

module.exports = {
  listCompanyBankAccounts,
  createCompanyBankAccount,
  updateCompanyBankAccount,
  makeDefaultCompanyBankAccount,
  activateCompanyBankAccount,
  deactivateCompanyBankAccount,
  deleteCompanyBankAccount,
};
