const express = require('express');
const { z } = require('zod');
const productController = require('../controllers/product.controller');
const purchaseController = require('../controllers/purchase.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid product ID') });
const emptyToUndefined = (v) => (v === '' ? undefined : v);

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});
const historyQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
});
const createSchema = z.object({
  code: z.preprocess(emptyToUndefined, z.string().trim().min(2).max(30).optional()),
  categoryId: z.string().uuid('Valid categoryId is required'),
  name: z.string().trim().min(2).max(120),
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']),
  bagWeightKg: z.coerce.number().positive().nullable().optional(),
  hsnCode: z.string().trim().max(16).nullable().optional(),
  gstRate: z.coerce.number().min(0).max(100).nullable().optional(),
  standardRate: z.preprocess(emptyToUndefined, z.coerce.number().min(0).nullable().optional()),
  minStock: z.coerce.number().min(0).default(0),
});
const updateSchema = createSchema.partial().extend({
  version: z.coerce.number().int().positive().optional(),
});

router.use(authenticate);

router.get('/', requireAnyPermission(['inventory.view', 'purchases.view']), validate({ query: listQuerySchema }), productController.listProducts);
router.get('/:id', requireAnyPermission(['inventory.view', 'purchases.view']), validate({ params: idParamSchema }), productController.getProduct);
router.post('/', requireAnyPermission(['inventory.create', 'inventory.edit']), validate({ body: createSchema }), productController.createProduct);
router.patch('/:id', requirePermission('inventory.edit'), validate({ params: idParamSchema, body: updateSchema }), productController.updateProduct);
router.post('/:id/activate', requirePermission('inventory.edit'), validate({ params: idParamSchema }), productController.activateProduct);
router.post('/:id/deactivate', requirePermission('inventory.edit'), validate({ params: idParamSchema }), productController.deactivateProduct);
router.get('/:id/purchase-history', requirePermission('purchases.history.view'), validate({ params: idParamSchema, query: historyQuerySchema }), purchaseController.getProductPurchaseHistory);

module.exports = router;
