const express = require('express');
const { z } = require('zod');
const vendorTypeController = require('../controllers/vendorType.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid vendor type ID') });
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});
const createSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80),
  isActive: z.boolean().optional(),
});
const updateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  isActive: z.boolean().optional(),
});

router.use(authenticate);

router.get('/', requirePermission('vendors.view'), validate({ query: listQuerySchema }), vendorTypeController.listVendorTypes);
router.post('/', requirePermission('vendors.create'), validate({ body: createSchema }), vendorTypeController.createVendorType);
router.patch('/:id', requirePermission('vendors.edit'), validate({ params: idParamSchema, body: updateSchema }), vendorTypeController.updateVendorType);

module.exports = router;
