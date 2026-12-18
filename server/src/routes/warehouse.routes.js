const express = require('express');
const { z } = require('zod');
const warehouseController = require('../controllers/warehouse.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid warehouse ID') });
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});
const emptyToUndefined = (v) => (v === '' ? undefined : v);

const createSchema = z.object({
  code: z.preprocess(emptyToUndefined, z.string().trim().min(2).max(30).optional()),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().max(500).nullable().optional(),
  capacityKg: z.preprocess(emptyToUndefined, z.coerce.number().min(0).nullable().optional()),
  managerName: z.string().trim().max(120).nullable().optional(),
  isDefault: z.boolean().optional(),
});
const updateSchema = z.object({
  code: z.preprocess(emptyToUndefined, z.string().trim().min(2).max(30).optional()),
  name: z.string().trim().min(2).max(120).optional(),
  address: z.string().trim().max(500).nullable().optional(),
  capacityKg: z.preprocess(emptyToUndefined, z.coerce.number().min(0).nullable().optional()),
  managerName: z.string().trim().max(120).nullable().optional(),
  version: z.coerce.number().int().positive().optional(),
});

router.use(authenticate);

router.get('/', requirePermission('inventory.view'), validate({ query: listQuerySchema }), warehouseController.listWarehouses);
router.post('/', requireAnyPermission(['inventory.create', 'inventory.edit']), validate({ body: createSchema }), warehouseController.createWarehouse);
router.patch('/:id', requirePermission('inventory.edit'), validate({ params: idParamSchema, body: updateSchema }), warehouseController.updateWarehouse);
router.post('/:id/make-default', requirePermission('inventory.edit'), validate({ params: idParamSchema }), warehouseController.makeDefaultWarehouse);
router.post('/:id/activate', requirePermission('inventory.edit'), validate({ params: idParamSchema }), warehouseController.activateWarehouse);
router.post('/:id/deactivate', requirePermission('inventory.edit'), validate({ params: idParamSchema }), warehouseController.deactivateWarehouse);

module.exports = router;
