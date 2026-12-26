const express = require('express');
const { z } = require('zod');
const salesReturnController = require('../controllers/salesReturn.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid sales return ID') });

const returnLineSchema = z.object({
  invoiceLineId: z.string().uuid('Invalid invoiceLineId'),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  quantity: decimalOrNumber,
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).optional(),
  bagWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  rate: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const createReturnSchema = z.object({
  invoiceId: z.string().uuid('Invalid invoiceId'),
  customerId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  returnDate: z.string().trim().regex(isoDateRegex, 'returnDate must be YYYY-MM-DD'),
  reason: z.string().trim().min(3, 'Reason is required').max(1000),
  lines: z.array(returnLineSchema).min(1, 'At least one return line is required'),
  submit: z.boolean().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  customerId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  invoiceId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const submitBodySchema = z.object({ comment: z.string().trim().max(500).nullable().optional() });
const approveBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});
const commentRequiredSchema = z.object({
  comment: z.string().trim().min(3, 'Comment (min 3 chars) is required').max(500),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});
const cancelBodySchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason (min 3 chars) is required').max(500),
  reversalDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const invoiceIdParamSchema = z.object({ invoiceId: z.string().uuid('Invalid invoiceId') });

router.use(authenticate);

router.get(
  '/returnable/:invoiceId',
  requireAnyPermission(['sales.return.create', 'sales.create', 'sales.return.view', 'sales.view', 'sales.invoice.view']),
  validate({ params: invoiceIdParamSchema }),
  salesReturnController.getReturnableInvoiceDetails
);
router.post('/', idempotency, requireAnyPermission(['sales.return.create', 'sales.create']), validate({ body: createReturnSchema }), salesReturnController.createSalesReturn);
router.get('/', requireAnyPermission(['sales.return.view', 'sales.view', 'sales.invoice.view']), validate({ query: listQuerySchema }), salesReturnController.listSalesReturns);
router.get('/:id', requireAnyPermission(['sales.return.view', 'sales.view', 'sales.invoice.view']), validate({ params: idParamSchema }), salesReturnController.getSalesReturn);

router.post('/:id/submit', requireAnyPermission(['sales.return.create', 'sales.create']), validate({ params: idParamSchema, body: submitBodySchema }), salesReturnController.submitSalesReturn);
router.post('/:id/approve', requirePermission('sales.return.approve'), validate({ params: idParamSchema, body: approveBodySchema }), salesReturnController.approveSalesReturn);
router.post('/:id/reject', requirePermission('sales.return.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), salesReturnController.rejectSalesReturn);
router.post('/:id/cancel', requireAnyPermission(['sales.return.approve', 'sales.cancel']), validate({ params: idParamSchema, body: cancelBodySchema }), salesReturnController.cancelSalesReturn);

module.exports = router;
