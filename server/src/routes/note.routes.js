const express = require('express');
const { z } = require('zod');
const noteController = require('../controllers/note.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid note ID') });

const createNoteSchema = z.object({
  noteType: z.enum(['SALES_CREDIT', 'SALES_DEBIT', 'PURCHASE_DEBIT', 'PURCHASE_CREDIT']),
  noteDate: z.string().trim().regex(isoDateRegex, 'noteDate must be YYYY-MM-DD'),
  partyId: z.string().uuid('Invalid partyId'),
  referenceType: z.preprocess(emptyToUndefined, z.enum(['SALES_INVOICE', 'PURCHASE']).optional()),
  referenceId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  salesInvoiceId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  purchaseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  reasonCategory: z.enum(['RATE_DIFFERENCE', 'WEIGHT_DIFFERENCE', 'QUALITY_DEDUCTION', 'SHORTAGE', 'GOODS_RETURN', 'OTHER']),
  reason: z.string().trim().min(3, 'Reason is required').max(1000),
  placeOfSupplyState: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{2}$/).nullable().optional()),
  isInterState: z.boolean().optional(),
  taxableAmount: decimalOrNumber,
  gstRate: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
  roundToRupee: z.boolean().optional(),
  metadata: z.any().optional(),
  submit: z.boolean().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  noteType: z.preprocess(emptyToUndefined, z.enum(['SALES_CREDIT', 'SALES_DEBIT', 'PURCHASE_DEBIT', 'PURCHASE_CREDIT']).optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  reasonCategory: z.preprocess(emptyToUndefined, z.enum(['RATE_DIFFERENCE', 'WEIGHT_DIFFERENCE', 'QUALITY_DEDUCTION', 'SHORTAGE', 'GOODS_RETURN', 'OTHER']).optional()),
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
const allocateBodySchema = z.object({
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid().optional(),
        purchaseId: z.string().uuid().optional(),
        targetId: z.string().uuid().optional(),
        amount: decimalOrNumber,
      })
    )
    .min(1),
});

router.use(authenticate);

router.post('/', idempotency, requireAnyPermission(['notes.create', 'sales.notes']), validate({ body: createNoteSchema }), noteController.createNote);
router.get('/', requireAnyPermission(['notes.view', 'sales.notes']), validate({ query: listQuerySchema }), noteController.listNotes);
router.get('/:id', requireAnyPermission(['notes.view', 'sales.notes']), validate({ params: idParamSchema }), noteController.getNote);

router.post('/:id/submit', requireAnyPermission(['notes.create', 'sales.notes']), validate({ params: idParamSchema, body: submitBodySchema }), noteController.submitNote);
router.post('/:id/approve', requirePermission('notes.approve'), validate({ params: idParamSchema, body: approveBodySchema }), noteController.approveNote);
router.post('/:id/reject', requirePermission('notes.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), noteController.rejectNote);
router.post('/:id/allocate', requireAnyPermission(['notes.create', 'notes.approve', 'receipts.allocate', 'payments.create']), validate({ params: idParamSchema, body: allocateBodySchema }), noteController.allocateNote);
router.post('/:id/cancel', requireAnyPermission(['notes.approve', 'sales.cancel']), validate({ params: idParamSchema, body: cancelBodySchema }), noteController.cancelNote);

module.exports = router;
