const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const salesInvoiceController = require('../controllers/salesInvoice.controller');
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

const idParamSchema = z.object({ id: z.string().uuid('Invalid sales invoice ID') });
const shareParamSchema = z.object({
  id: z.string().uuid('Invalid sales invoice ID'),
  linkId: z.string().uuid('Invalid share link ID'),
});
const attParamSchema = z.object({
  id: z.string().uuid('Invalid sales invoice ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const invoiceLineSchema = z.object({
  productId: z.string().uuid('Invalid productId'),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid warehouseId').optional()),
  quantity: decimalOrNumber,
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).optional(),
  bagWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  rate: decimalOrNumber,
  discountPercent: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  discountAmount: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  gstRate: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  hsnCode: z.string().trim().max(16).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const clientTotalsSchema = z
  .object({
    subtotal: decimalOrNumber.optional(),
    discountTotal: decimalOrNumber.optional(),
    taxableTotal: decimalOrNumber.optional(),
    cgstTotal: decimalOrNumber.optional(),
    sgstTotal: decimalOrNumber.optional(),
    igstTotal: decimalOrNumber.optional(),
    chargesTotal: decimalOrNumber.optional(),
    roundOff: z.union([z.string().trim(), z.number()]).optional(),
    grandTotal: decimalOrNumber.optional(),
  })
  .optional();

const calculateSchema = z.object({
  customerId: z.string().uuid('Invalid customerId'),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  invoiceDate: z.string().trim().regex(isoDateRegex, 'invoiceDate must be YYYY-MM-DD').optional(),
  customerGstin: z.preprocess(emptyToUndefined, z.string().trim().max(15).nullable().optional()),
  placeOfSupplyState: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{2}$/).nullable().optional()),
  shippingAddress: z.string().trim().max(1000).nullable().optional(),
  transportCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  loadingCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  juteBoriCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  otherCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  lines: z.array(invoiceLineSchema).min(1, 'At least one invoice line is required'),
  clientTotals: clientTotalsSchema,
});

const createInvoiceSchema = z.object({
  customerId: z.string().uuid('Invalid customerId'),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  invoiceDate: z.string().trim().regex(isoDateRegex, 'invoiceDate must be YYYY-MM-DD'),
  dueDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
  billingAddress: z.string().trim().max(1000).nullable().optional(),
  shippingAddress: z.string().trim().max(1000).nullable().optional(),
  customerGstin: z.preprocess(emptyToUndefined, z.string().trim().max(15).nullable().optional()),
  placeOfSupplyState: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{2}$/).nullable().optional()),
  transportCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  loadingCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  juteBoriCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  otherCharges: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  confirmDuplicate: z.boolean().optional(),
  lines: z.array(invoiceLineSchema).min(1, 'At least one invoice line is required'),
  clientTotals: clientTotalsSchema,
});

const updateInvoiceSchema = createInvoiceSchema.partial().extend({
  version: z.coerce.number().int().positive('version is required'),
  lines: z.array(invoiceLineSchema).min(1).optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  customerId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  createdById: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
  paymentStatus: z.preprocess(emptyToUndefined, z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional()),
  overdueOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  minAmount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
  maxAmount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const submitBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
  overrideCreditLimit: z.boolean().optional(),
  overrideReason: z.string().trim().max(500).nullable().optional(),
});

const approveBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
  overrideCreditLimit: z.boolean().optional(),
  overrideReason: z.string().trim().max(500).nullable().optional(),
});

const commentRequiredSchema = z.object({
  comment: z.string().trim().min(3, 'Comment must be at least 3 characters').max(500),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const cancelBodySchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
  reversalDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const pdfQuerySchema = z.object({
  pageSize: z.preprocess(emptyToUndefined, z.enum(['A4', 'A5', 'a4', 'a5']).optional()),
});

const shareBodySchema = z.object({
  expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
  maxDownloads: z.coerce.number().int().min(1).max(1000).nullable().optional(),
});

const recordInvoicePaymentSchema = z.object({
  receiptDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  receivedAmount: z.preprocess(emptyToUndefined, decimalOrNumber.optional()),
  paymentMode: z.string().trim().min(2).max(30),
  companyBankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  transactionId: z.string().trim().max(60).nullable().optional(),
  rrn: z.string().trim().max(60).nullable().optional(),
  utr: z.string().trim().max(60).nullable().optional(),
  transactionDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
  counterpartyBank: z.string().trim().max(160).nullable().optional(),
  counterpartyUpi: z.string().trim().max(160).nullable().optional(),
  bankUpiDetails: z.string().trim().max(160).nullable().optional(),
  instrumentNumber: z.string().trim().max(60).nullable().optional(),
  instrumentDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  acknowledgeWarnings: z.boolean().optional(),
  confirmDuplicate: z.boolean().optional(),
  submit: z.boolean().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
});

router.use(authenticate);

router.post('/calculate', requireAnyPermission(['sales.invoice.create', 'sales.create']), validate({ body: calculateSchema }), salesInvoiceController.calculate);

router.post('/', idempotency, requireAnyPermission(['sales.invoice.create', 'sales.create']), validate({ body: createInvoiceSchema }), salesInvoiceController.createInvoice);
router.get('/', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view']), validate({ query: listQuerySchema }), salesInvoiceController.listInvoices);
router.get('/:id', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view']), validate({ params: idParamSchema }), salesInvoiceController.getInvoice);
router.patch('/:id', requireAnyPermission(['sales.invoice.update', 'sales.edit']), validate({ params: idParamSchema, body: updateInvoiceSchema }), salesInvoiceController.updateInvoice);

router.post('/:id/submit', requireAnyPermission(['sales.invoice.submit', 'sales.invoice.create', 'sales.create']), validate({ params: idParamSchema, body: submitBodySchema }), salesInvoiceController.submitInvoice);
router.post('/:id/approve', requirePermission('sales.invoice.approve'), validate({ params: idParamSchema, body: approveBodySchema }), salesInvoiceController.approveInvoice);
router.post('/:id/reject', requirePermission('sales.invoice.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), salesInvoiceController.rejectInvoice);
router.post('/:id/return', requirePermission('sales.invoice.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), salesInvoiceController.returnInvoice);
router.post('/:id/cancel', requireAnyPermission(['sales.invoice.cancel', 'sales.cancel', 'sales.invoice.update', 'sales.edit']), validate({ params: idParamSchema, body: cancelBodySchema }), salesInvoiceController.cancelInvoice);
router.post('/:id/clone', idempotency, requireAnyPermission(['sales.invoice.create', 'sales.create']), validate({ params: idParamSchema }), salesInvoiceController.cloneInvoice);

router.get('/:id/pdf', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view']), validate({ params: idParamSchema, query: pdfQuerySchema }), salesInvoiceController.downloadPdf);
router.post('/:id/share', requireAnyPermission(['sales.invoice.share', 'sales.invoice.view.all']), validate({ params: idParamSchema, body: shareBodySchema }), salesInvoiceController.createShare);
router.delete('/:id/share/:linkId', requireAnyPermission(['sales.invoice.share', 'sales.invoice.view.all']), validate({ params: shareParamSchema }), salesInvoiceController.revokeShare);

router.get('/:id/payments', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view', 'receipts.view']), validate({ params: idParamSchema }), salesInvoiceController.listPayments);
router.post('/:id/payments', idempotency, requirePermission('receipts.create'), validate({ params: idParamSchema, body: recordInvoicePaymentSchema }), salesInvoiceController.recordPayment);

router.post('/:id/attachments', requireAnyPermission(['sales.invoice.create', 'sales.invoice.update', 'sales.invoice.view.all', 'sales.edit']), validate({ params: idParamSchema }), upload.single('file'), salesInvoiceController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['sales.invoice.update', 'sales.invoice.view.all', 'sales.edit']), validate({ params: attParamSchema }), salesInvoiceController.deleteAttachment);
router.get('/:id/attachments/:attId/url', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view', 'documents.view']), validate({ params: attParamSchema }), salesInvoiceController.getAttachmentUrls);
router.get('/:id/attachments/:attId/preview', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view', 'documents.view']), validate({ params: attParamSchema }), salesInvoiceController.previewAttachment);
router.get('/:id/attachments/:attId/download', requireAnyPermission(['sales.invoice.view', 'sales.invoice.view.all', 'sales.view', 'documents.view']), validate({ params: attParamSchema }), salesInvoiceController.downloadAttachment);

module.exports = router;
