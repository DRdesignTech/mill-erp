const roleService = require('../services/role.service');
const { sendSuccess } = require('../utils/responses');

async function listRoles(_req, res) {
  const roles = await roleService.listRoles();
  return sendSuccess(res, roles);
}

async function getRole(req, res) {
  const role = await roleService.getRoleById(req.params.id);
  return sendSuccess(res, role);
}

async function listPermissions(_req, res) {
  const permissions = await roleService.listPermissions();
  return sendSuccess(res, permissions);
}

async function updateRolePermissions(req, res) {
  const updated = await roleService.updateRolePermissions(
    req.params.id,
    req.body.permissions,
    {
      actorUserId: req.user.id,
      ip: req.ip,
      requestId: req.requestId,
    }
  );
  return sendSuccess(res, updated);
}

module.exports = {
  listRoles,
  getRole,
  listPermissions,
  updateRolePermissions,
};
