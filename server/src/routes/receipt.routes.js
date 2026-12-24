const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const receiptController = require('../controllers/receipt.controller');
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

const idParamSchema = z.object({ id: z.string().uuid('Invalid receipt ID') });
const attParamSchema = z.object({
  id: z.string().uuid('Invalid receipt ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const allocationItemSchema = z.object({
  invoiceId: z.string().uuid('Invalid invoiceId'),
  amount: decimalOrNumber,
});

const createReceiptSchema = z.object({
  customerId: z.string().uuid('Invalid customerId'),
  receiptDate: z.string().trim().regex(isoDateRegex, 'receiptDate must be YYYY-MM-DD'),
  receivedAmount: decimalOrNumber,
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
  allocations: z.array(allocationItemSchema).optional(),
  acknowledgeWarnings: z.boolean().optional(),
  confirmDuplicate: z.boolean().optional(),
  submit: z.boolean().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
});

const updateReceiptSchema = createReceiptSchema
  .omit({ customerId: true, submit: true, comment: true })
  .partial()
  .extend({
    version: z.coerce.number().int().positive('version is required'),
  });

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  customerId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  paymentMode: z.preprocess(emptyToUndefined, z.enum(['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED']).optional()),
  reconciliationStatus: z.preprocess(emptyToUndefined, z.enum(['NOT_RECONCILED', 'RECONCILED']).optional()),
  utr: z.string().optional(),
  rrn: z.string().optional(),
  transactionId: z.string().optional(),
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
  comment: z.string().trim().min(3, 'Comment (min 3 chars) is required').max(500),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const cancelBodySchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason (min 3 chars) is required').max(500),
  reversalDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const allocateBodySchema = z.object({
  allocations: z.array(allocationItemSchema).min(1, 'At least one allocation is required'),
});

const deallocateBodySchema = z.object({
  settlementId: z.string().uuid('Invalid settlementId'),
  reason: z.string().trim().min(3, 'Reason (min 3 chars) is required').max(500),
});

const allowSignedOrAuth = (req, res, next) => {
  if (req.query?.token) return next();
  return authenticate(req, res, (err) => {
    if (err) return next(err);
    return requireAnyPermission(['receipts.attachments.view', 'receipts.screenshots', 'receipts.view'])(req, res, next);
  });
};

// Signed-URL attachment preview/download (validated by HMAC token when ?token is supplied, else Bearer auth)
router.get('/:id/attachments/:attId/preview', validate({ params: attParamSchema }), allowSignedOrAuth, receiptController.previewAttachment);
router.get('/:id/attachments/:attId/download', validate({ params: attParamSchema }), allowSignedOrAuth, receiptController.downloadAttachment);

router.use(authenticate);

router.post('/', idempotency, requirePermission('receipts.create'), validate({ body: createReceiptSchema }), receiptController.createReceipt);
router.get('/', requireAnyPermission(['receipts.view', 'receipts.view.all']), validate({ query: listQuerySchema }), receiptController.listReceipts);
router.get('/:id', requireAnyPermission(['receipts.view', 'receipts.view.all']), validate({ params: idParamSchema }), receiptController.getReceipt);
router.patch('/:id', requireAnyPermission(['receipts.update', 'receipts.edit']), validate({ params: idParamSchema, body: updateReceiptSchema }), receiptController.updateReceipt);

router.post('/:id/submit', requireAnyPermission(['receipts.submit', 'receipts.create']), validate({ params: idParamSchema, body: submitBodySchema }), receiptController.submitReceipt);
router.post('/:id/approve', requirePermission('receipts.approve'), validate({ params: idParamSchema, body: approveBodySchema }), receiptController.approveReceipt);
router.post('/:id/reject', requirePermission('receipts.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), receiptController.rejectReceipt);
router.post('/:id/cancel', requirePermission('receipts.cancel'), validate({ params: idParamSchema, body: cancelBodySchema }), receiptController.cancelReceipt);

router.post('/:id/allocate', requirePermission('receipts.allocate'), validate({ params: idParamSchema, body: allocateBodySchema }), receiptController.allocateReceipt);
router.post('/:id/deallocate', requirePermission('receipts.allocate'), validate({ params: idParamSchema, body: deallocateBodySchema }), receiptController.deallocateReceipt);

router.get('/:id/pdf', requireAnyPermission(['receipts.view', 'receipts.view.all']), validate({ params: idParamSchema }), receiptController.downloadPdf);
router.post('/:id/attachments', requireAnyPermission(['receipts.attachments.upload', 'receipts.screenshots', 'receipts.create']), validate({ params: idParamSchema }), upload.single('file'), receiptController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['receipts.attachments.upload', 'receipts.edit', 'receipts.create']), validate({ params: attParamSchema }), receiptController.deleteAttachment);
router.get('/:id/attachments/:attId/url', requireAnyPermission(['receipts.attachments.view', 'receipts.screenshots', 'receipts.view']), validate({ params: attParamSchema }), receiptController.getAttachmentUrls);

module.exports = router;
