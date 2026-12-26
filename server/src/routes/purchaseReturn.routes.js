const express = require('express');
const { z } = require('zod');
const purchaseReturnController = require('../controllers/purchaseReturn.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);
const idParamSchema = z.object({ id: z.string().uuid('Invalid purchase return ID') });

const returnLineSchema = z.object({
  purchaseLineId: z.string().uuid('Invalid purchaseLineId'),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid warehouseId').nullable().optional()),
  quantity: decimalOrNumber,
  rate: decimalOrNumber.optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const clientTotalsSchema = z
  .object({
    subtotal: decimalOrNumber.optional(),
    taxTotal: decimalOrNumber.optional(),
    roundOff: z.union([z.string().trim(), z.number()]).optional(),
    netAmount: decimalOrNumber.optional(),
  })
  .optional();

const createReturnSchema = z.object({
  purchaseId: z.string().uuid('Invalid purchaseId'),
  returnDate: z.string().trim().regex(isoDateRegex, 'returnDate must be YYYY-MM-DD'),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
  lines: z.array(returnLineSchema).min(1, 'At least one return line is required'),
  clientTotals: clientTotalsSchema,
});

const updateReturnSchema = z.object({
  version: z.coerce.number().int().positive('version is required'),
  returnDate: z.string().trim().regex(isoDateRegex, 'returnDate must be YYYY-MM-DD').optional(),
  reason: z.string().trim().min(3).max(500).optional(),
  lines: z.array(returnLineSchema).min(1).optional(),
  clientTotals: clientTotalsSchema,
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  scope: z.preprocess(emptyToUndefined, z.enum(['mine', 'all']).optional()),
  purchaseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const submitBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
});

const approveBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const commentRequiredSchema = z.object({
  comment: z.string().trim().min(3, 'Comment must be at least 3 characters').max(500),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const cancelBodySchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
  reversalDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'reversalDate must be YYYY-MM-DD').optional()),
});

const purchaseIdParamSchema = z.object({ purchaseId: z.string().uuid('Invalid purchaseId') });

router.use(authenticate);

router.get(
  '/returnable/:purchaseId',
  requireAnyPermission(['purchases.return.create', 'purchases.return.view']),
  validate({ params: purchaseIdParamSchema }),
  purchaseReturnController.getReturnablePurchaseDetails
);
router.post('/', idempotency, requirePermission('purchases.return.create'), validate({ body: createReturnSchema }), purchaseReturnController.createPurchaseReturn);
router.get('/', requirePermission('purchases.return.view'), validate({ query: listQuerySchema }), purchaseReturnController.listPurchaseReturns);
router.get('/:id', requirePermission('purchases.return.view'), validate({ params: idParamSchema }), purchaseReturnController.getPurchaseReturn);
router.patch('/:id', requirePermission('purchases.return.create'), validate({ params: idParamSchema, body: updateReturnSchema }), purchaseReturnController.updatePurchaseReturn);

router.post('/:id/submit', requirePermission('purchases.return.create'), validate({ params: idParamSchema, body: submitBodySchema }), purchaseReturnController.submitPurchaseReturn);
router.post('/:id/approve', requirePermission('purchases.return.approve'), validate({ params: idParamSchema, body: approveBodySchema }), purchaseReturnController.approvePurchaseReturn);
router.post('/:id/reject', requirePermission('purchases.return.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), purchaseReturnController.rejectPurchaseReturn);
router.post('/:id/return', requirePermission('purchases.return.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), purchaseReturnController.returnPurchaseReturnForChanges);
router.post('/:id/cancel', requireAnyPermission(['purchases.cancel', 'purchases.return.create']), validate({ params: idParamSchema, body: cancelBodySchema }), purchaseReturnController.cancelPurchaseReturn);

module.exports = router;
