const express = require('express');
const { z } = require('zod');
const userController = require('../controllers/user.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const idParamSchema = z.object({
  id: z.string().uuid('Invalid user ID'),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  roleCode: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email is required').max(160),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile must be a 10-digit Indian mobile number'),
  roleCode: z.string().trim().min(2, 'roleCode is required').max(32),
  designation: z.string().trim().max(120).optional().nullable(),
  password: z.string().min(8, 'Initial password must be at least 8 characters').optional(),
});

const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(160).optional(),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Mobile must be a 10-digit Indian mobile number').optional(),
  roleCode: z.string().trim().min(2).max(32).optional(),
  designation: z.string().trim().max(120).optional().nullable(),
  userCode: z.string().optional(),
  idLetter: z.string().optional(),
  version: z.coerce.number().int().positive().optional(),
});

const adminResetPasswordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters').optional(),
});

router.use(authenticate, requirePermission('admin.users'));

router.get('/', validate({ query: listQuerySchema }), userController.listUsers);
router.post('/', idempotency, validate({ body: createUserSchema }), userController.createUser);
router.get('/:id', validate({ params: idParamSchema }), userController.getUser);
router.patch('/:id', validate({ params: idParamSchema, body: updateUserSchema }), userController.updateUser);
router.post('/:id/deactivate', validate({ params: idParamSchema }), userController.deactivateUser);
router.post('/:id/activate', validate({ params: idParamSchema }), userController.activateUser);

router.post('/:id/reset-password', validate({ params: idParamSchema, body: adminResetPasswordSchema }), userController.resetUserPassword);

module.exports = router;
