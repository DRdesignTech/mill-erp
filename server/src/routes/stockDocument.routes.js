const express = require('express');
const { z } = require('zod');
const inventoryController = require('../controllers/inventory.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const idParamSchema = z.object({ id: z.string().uuid('Invalid document ID') });

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  type: z.preprocess(emptyToUndefined, z.enum(['DISPATCH', 'TRANSFER', 'ADJUSTMENT', 'OPENING_STOCK']).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'POSTED', 'REJECTED', 'RETURNED', 'REVERSED', 'CANCELLED']).optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const reverseBodySchema = z.object({
  reason: z.string().trim().min(3, 'Reversal reason (min 3 chars) is required').max(500),
  reversalDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'reversalDate must be YYYY-MM-DD').optional()),
});

router.use(authenticate);

router.get('/', requirePermission('inventory.view'), validate({ query: listQuerySchema }), inventoryController.listDocuments);
router.get('/:id', requirePermission('inventory.view'), validate({ params: idParamSchema }), inventoryController.getDocumentById);
router.post('/:id/reverse', requirePermission('inventory.document.reverse'), validate({ params: idParamSchema, body: reverseBodySchema }), inventoryController.reverseDocument);

module.exports = router;
