const userService = require('../services/user.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listUsers(req, res) {
  const { items, meta } = await userService.listUsers(req.validatedQuery || req.query);
  return sendSuccess(res, items, meta);
}

async function getUser(req, res) {
  const user = await userService.getUserById(req.params.id);
  return sendSuccess(res, user);
}

async function createUser(req, res) {
  const result = await userService.createUser(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, result);
}

async function updateUser(req, res) {
  const user = await userService.updateUser(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, user);
}

async function deactivateUser(req, res) {
  const user = await userService.setUserActive(req.params.id, false, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, user);
}

async function activateUser(req, res) {
  const user = await userService.setUserActive(req.params.id, true, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, user);
}

async function resetUserPassword(req, res) {
  const result = await userService.adminResetUserPassword(req.params.id, req.body?.password, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

module.exports = {
  listUsers,
  getUser,
  createUser,
  updateUser,
  deactivateUser,
  activateUser,
  resetUserPassword,
};
