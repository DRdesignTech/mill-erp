const express = require('express');
const { z } = require('zod');
const productionController = require('../controllers/production.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const idParamSchema = z.object({ id: z.string().uuid('Invalid batch ID') });

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().trim().max(120).optional(),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['COMPLETED', 'PROCESSING', 'CANCELLED']).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const createBatchSchema = z.object({
  batchDate: z.string().trim().regex(isoDateRegex, 'batchDate must be YYYY-MM-DD').optional(),
  date: z.string().trim().regex(isoDateRegex, 'date must be YYYY-MM-DD').optional(),
  warehouseId: z.string().uuid('Valid warehouseId is required'),
  finishedWarehouseId: z.preprocess(emptyToUndefined, z.string().uuid('Valid finishedWarehouseId is required').nullable().optional()),
  rawProductId: z.string().uuid('Valid rawProductId is required'),
  rawInputKg: z.coerce.number().positive('rawInputKg must be > 0'),
  finishedProductId: z.string().uuid('Valid finishedProductId is required'),
  finishedOutputKg: z.coerce.number().positive('finishedOutputKg must be > 0'),
  byProducts: z
    .array(
      z.object({
        productId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
        name: z.string().trim().min(1).max(120),
        qtyKg: z.coerce.number().min(0),
      })
    )
    .optional()
    .default([]),
  remarks: z.string().trim().max(500).nullable().optional(),
}).refine((d) => Boolean(d.batchDate || d.date), {
  message: 'batchDate (YYYY-MM-DD) is required',
  path: ['batchDate'],
});

router.use(authenticate);

router.get('/batches', requireAnyPermission(['production.view', 'inventory.view']), validate({ query: listQuerySchema }), productionController.listBatches);
router.get('/batches/:id', requireAnyPermission(['production.view', 'inventory.view']), validate({ params: idParamSchema }), productionController.getBatch);
router.post('/batches', idempotency, requirePermission('production.edit'), validate({ body: createBatchSchema }), productionController.createBatch);

module.exports = router;
