const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const purchaseController = require('../controllers/purchase.controller');
const pickupController = require('../controllers/pickup.controller');
const paymentController = require('../controllers/payment.controller');
const noteController = require('../controllers/note.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(env.MAX_UPLOAD_BYTES, 50 * 1024 * 1024),
    files: 1,
  },
});

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid purchase ID') });
const attachmentParamsSchema = z.object({
  id: z.string().uuid('Invalid purchase ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const lineSchema = z.object({
  productId: z.string().uuid('Invalid productId'),
  quantity: decimalOrNumber,
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).optional(),
  bagWeightKg: decimalOrNumber.nullable().optional(),
  rate: decimalOrNumber,
  taxRate: decimalOrNumber.optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  // Optional client-calculated values validated against server calculations
  weightKg: decimalOrNumber.optional(),
  amount: decimalOrNumber.optional(),
  taxAmount: decimalOrNumber.optional(),
});

const chargeSchema = z.object({
  chargeType: z.enum(['LOADING', 'TRANSPORTATION', 'LABOUR', 'COMMISSION', 'OTHER']),
  amount: decimalOrNumber,
  direction: z.enum(['ADD', 'DEDUCT']).optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const clientTotalsSchema = z
  .object({
    subtotal: decimalOrNumber.optional(),
    chargesAdd: decimalOrNumber.optional(),
    chargesDeduct: decimalOrNumber.optional(),
    taxTotal: decimalOrNumber.optional(),
    roundOff: z.union([z.string().trim(), z.number()]).optional(),
    netPayable: decimalOrNumber.optional(),
  })
  .optional();

const calculateSchema = z.object({
  lines: z.array(lineSchema).min(1, 'At least one purchase line is required'),
  charges: z.array(chargeSchema).optional(),
  clientTotals: clientTotalsSchema,
});

const createPurchaseSchema = z.object({
  purchaseDate: z.string().trim().regex(isoDateRegex, 'purchaseDate must be YYYY-MM-DD'),
  vendorId: z.string().uuid('Invalid vendorId'),
  billNumber: z.string().trim().max(80).nullable().optional(),
  billDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'billDate must be YYYY-MM-DD').nullable().optional()),
  remarks: z.string().trim().max(1000).nullable().optional(),
  source: z.enum(['MANUAL', 'EXCEL_IMPORT']).optional(),
  importRowId: z.string().uuid().nullable().optional(),
  confirmDuplicate: z.boolean().optional(),
  duplicateReason: z.string().trim().max(500).nullable().optional(),
  lines: z.array(lineSchema).min(1, 'At least one purchase line is required'),
  charges: z.array(chargeSchema).optional(),
  clientTotals: clientTotalsSchema,
});

const updatePurchaseSchema = z.object({
  version: z.coerce.number().int().positive('version is required for optimistic locking'),
  purchaseDate: z.string().trim().regex(isoDateRegex, 'purchaseDate must be YYYY-MM-DD').optional(),
  vendorId: z.string().uuid('Invalid vendorId').optional(),
  billNumber: z.string().trim().max(80).nullable().optional(),
  billDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'billDate must be YYYY-MM-DD').nullable().optional()),
  remarks: z.string().trim().max(1000).nullable().optional(),
  confirmDuplicate: z.boolean().optional(),
  duplicateReason: z.string().trim().max(500).nullable().optional(),
  lines: z.array(lineSchema).min(1, 'At least one purchase line is required').optional(),
  charges: z.array(chargeSchema).optional(),
  clientTotals: clientTotalsSchema,
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  scope: z.preprocess(emptyToUndefined, z.enum(['mine', 'all']).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  createdById: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
  paymentStatus: z.preprocess(emptyToUndefined, z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional()),
  source: z.preprocess(emptyToUndefined, z.enum(['MANUAL', 'EXCEL_IMPORT']).optional()),
  minAmount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
  maxAmount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
});

const summaryQuerySchema = z.object({
  scope: z.preprocess(emptyToUndefined, z.enum(['mine', 'all']).optional()),
});

const submitBodySchema = z.object({
  confirmDuplicate: z.boolean().optional(),
  duplicateReason: z.string().trim().max(500).nullable().optional(),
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

router.use(authenticate);

// Dry-run calculation & summary (before /:id)
router.post('/calculate', requirePermission('purchases.create'), validate({ body: calculateSchema }), purchaseController.calculatePurchase);
router.get('/summary', requirePermission('purchases.view'), validate({ query: summaryQuerySchema }), purchaseController.getPurchaseSummary);

// Core CRUD
router.post('/', idempotency, requirePermission('purchases.create'), validate({ body: createPurchaseSchema }), purchaseController.createPurchase);
router.get('/', requirePermission('purchases.view'), validate({ query: listQuerySchema }), purchaseController.listPurchases);
router.get('/:id', requirePermission('purchases.view'), validate({ params: idParamSchema }), purchaseController.getPurchase);
router.get('/:id/receipt-summary', requireAnyPermission(['purchases.view', 'pickups.view', 'inventory.view']), validate({ params: idParamSchema }), pickupController.getPurchaseReceiptSummary);
router.patch('/:id', requireAnyPermission(['purchases.update', 'purchases.edit']), validate({ params: idParamSchema, body: updatePurchaseSchema }), purchaseController.updatePurchase);

// Lifecycle actions
router.post('/:id/submit', requirePermission('purchases.submit'), validate({ params: idParamSchema, body: submitBodySchema }), purchaseController.submitPurchase);
router.post('/:id/approve', requirePermission('purchases.approve'), validate({ params: idParamSchema, body: approveBodySchema }), purchaseController.approvePurchase);
router.post('/:id/reject', requirePermission('purchases.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), purchaseController.rejectPurchase);
router.post('/:id/return', requirePermission('purchases.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), purchaseController.returnPurchaseForChanges);
router.post('/:id/cancel', requireAnyPermission(['purchases.cancel', 'purchases.update', 'purchases.edit']), validate({ params: idParamSchema, body: cancelBodySchema }), purchaseController.cancelPurchase);
router.post('/:id/clone', idempotency, requirePermission('purchases.create'), validate({ params: idParamSchema }), purchaseController.clonePurchase);

// M6 Part B: Vendor payments & M5 weight-difference prefill on purchase
router.get('/:id/payments', requireAnyPermission(['purchases.view', 'payments.view']), validate({ params: idParamSchema }), paymentController.listPaymentsForPurchase);
router.post(
  '/:id/payments',
  idempotency,
  requirePermission('payments.create'),
  validate({
    params: idParamSchema,
    body: z.object({
      paymentDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
      amount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
      paymentMode: z.string().trim().min(2).max(30),
      companyBankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
      transactionId: z.string().trim().max(60).nullable().optional(),
      rrn: z.string().trim().max(60).nullable().optional(),
      utr: z.string().trim().max(60).nullable().optional(),
      transactionDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
      counterpartyBank: z.string().trim().max(160).nullable().optional(),
      counterpartyUpi: z.string().trim().max(160).nullable().optional(),
      instrumentNumber: z.string().trim().max(60).nullable().optional(),
      instrumentDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
      remarks: z.string().trim().max(500).nullable().optional(),
      acknowledgeWarnings: z.boolean().optional(),
      confirmDuplicate: z.boolean().optional(),
  duplicateReason: z.string().trim().max(500).nullable().optional(),
      submit: z.boolean().optional(),
      comment: z.string().trim().max(500).nullable().optional(),
    }),
  }),
  paymentController.recordPaymentForPurchase
);
router.get('/:id/weight-difference', requireAnyPermission(['notes.create', 'purchases.view']), validate({ params: idParamSchema }), noteController.getWeightDifferencePrefill);

// Bill attachments
router.post('/:id/attachments', requireAnyPermission(['purchases.update', 'purchases.edit']), validate({ params: idParamSchema }), upload.single('file'), purchaseController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['purchases.update', 'purchases.edit']), validate({ params: attachmentParamsSchema }), purchaseController.deleteAttachment);
router.get('/:id/attachments/:attId/download', requirePermission('purchases.view'), validate({ params: attachmentParamsSchema }), purchaseController.downloadAttachmentSignedUrl);

module.exports = router;
