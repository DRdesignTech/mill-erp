const express = require('express');
const { z } = require('zod');
const roleController = require('../controllers/role.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const idParamSchema = z.object({
  id: z.string().uuid('Invalid role ID'),
});

const updatePermissionsSchema = z.object({
  permissions: z.array(z.string().trim().min(1)).max(200),
});

router.use(authenticate, requirePermission('admin.roles'));

router.get('/', roleController.listRoles);
router.get('/:id', validate({ params: idParamSchema }), roleController.getRole);
router.put('/:id/permissions', validate({ params: idParamSchema, body: updatePermissionsSchema }), roleController.updateRolePermissions);

module.exports = router;
