const express = require('express');
const { z } = require('zod');
const productController = require('../controllers/product.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid category ID') });
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});
const createSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(80),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});
const updateSchema = z.object({
  code: z.string().trim().min(2).max(20).optional(),
  name: z.string().trim().min(2).max(80).optional(),
  displayOrder: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

router.use(authenticate);

router.get('/', requirePermission('inventory.view'), validate({ query: listQuerySchema }), productController.listCategories);
router.post('/', requireAnyPermission(['inventory.create', 'inventory.edit']), validate({ body: createSchema }), productController.createCategory);
router.patch('/:id', requirePermission('inventory.edit'), validate({ params: idParamSchema, body: updateSchema }), productController.updateCategory);

module.exports = router;
