const express = require('express');
const { z } = require('zod');
const stockValuationController = require('../controllers/stockValuation.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid stock valuation ID') });

const suggestQuerySchema = z.object({
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'asOn must be YYYY-MM-DD').optional()),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const createBodySchema = z.object({
  asOnDate: z.string().trim().regex(isoDateRegex, 'asOnDate must be YYYY-MM-DD'),
  method: z.enum(['WEIGHTED_AVERAGE', 'MANUAL']).optional().default('WEIGHTED_AVERAGE'),
  notes: z.string().trim().max(500).nullable().optional(),
  lines: z.array(
    z.object({
      productId: z.string().uuid('Valid productId is required'),
      quantityKg: decimalOrNumber,
      ratePerKg: decimalOrNumber,
    })
  ),
});

router.use(authenticate);

router.get('/suggest', requirePermission('stock.valuation.view'), validate({ query: suggestQuerySchema }), stockValuationController.suggest);
router.get('/', requirePermission('stock.valuation.view'), validate({ query: listQuerySchema }), stockValuationController.list);
router.get('/:id', requirePermission('stock.valuation.view'), validate({ params: idParamSchema }), stockValuationController.getById);
router.post('/', requirePermission('stock.valuation.manage'), idempotency, validate({ body: createBodySchema }), stockValuationController.create);

module.exports = router;
