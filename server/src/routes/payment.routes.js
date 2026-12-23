const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const { AppError } = require('../utils/errors');
const paymentController = require('../controllers/payment.controller');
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

const idParamSchema = z.object({ id: z.string().uuid('Invalid payment ID') });
const attParamSchema = z.object({
  id: z.string().uuid('Invalid payment ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const allocationItemSchema = z.object({
  purchaseId: z.string().uuid('Invalid purchaseId'),
  amount: decimalOrNumber,
});

const createPaymentSchema = z.object({
  payeeType: z.enum(['VENDOR', 'CUSTOMER']).optional().default('VENDOR'),
  partyId: z.string().uuid('Invalid partyId'),
  paymentDate: z.string().trim().regex(isoDateRegex, 'paymentDate must be YYYY-MM-DD'),
  amount: decimalOrNumber,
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

const updatePaymentSchema = createPaymentSchema
  .omit({ payeeType: true, partyId: true, submit: true, comment: true })
  .partial()
  .extend({
    version: z.coerce.number().int().positive('version is required'),
  });

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  payeeType: z.preprocess(emptyToUndefined, z.enum(['VENDOR', 'CUSTOMER']).optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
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
  allocations: z.array(allocationItemSchema).min(1, 'At least one allocation is required'),
});
const deallocateBodySchema = z.object({
  settlementId: z.string().uuid('Invalid settlementId'),
  reason: z.string().trim().min(3, 'Reason (min 3 chars) is required').max(500),
});

function checkCreatePaymentPermission(req, _res, next) {
  const perms = req.userPermissions;
  const isCustomerRefund = String(req.body?.payeeType || 'VENDOR').toUpperCase() === 'CUSTOMER';
  if (isCustomerRefund && (!perms || !perms.has('payments.refund.create'))) {
    return next(new AppError('FORBIDDEN', 'Missing permission payments.refund.create to create customer refunds'));
  }
  return next();
}

const allowSignedOrAuth = (req, res, next) => {
  if (req.query?.token) return next();
  return authenticate(req, res, (err) => {
    if (err) return next(err);
    return requireAnyPermission(['payments.attachments.view', 'payments.view'])(req, res, next);
  });
};

// Signed-URL attachment preview/download (validated by HMAC token when ?token is supplied, else Bearer auth)
router.get('/:id/attachments/:attId/preview', validate({ params: attParamSchema }), allowSignedOrAuth, paymentController.previewAttachment);
router.get('/:id/attachments/:attId/download', validate({ params: attParamSchema }), allowSignedOrAuth, paymentController.downloadAttachment);

router.use(authenticate);

router.post('/', idempotency, requirePermission('payments.create'), validate({ body: createPaymentSchema }), checkCreatePaymentPermission, paymentController.createPayment);
router.get('/', requirePermission('payments.view'), validate({ query: listQuerySchema }), paymentController.listPayments);
router.get('/:id', requirePermission('payments.view'), validate({ params: idParamSchema }), paymentController.getPayment);
router.patch('/:id', requirePermission('payments.edit'), validate({ params: idParamSchema, body: updatePaymentSchema }), paymentController.updatePayment);

router.post('/:id/submit', requirePermission('payments.create'), validate({ params: idParamSchema, body: submitBodySchema }), paymentController.submitPayment);
router.post('/:id/approve', requirePermission('payments.approve'), validate({ params: idParamSchema, body: approveBodySchema }), paymentController.approvePayment);
router.post('/:id/reject', requirePermission('payments.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), paymentController.rejectPayment);
router.post('/:id/cancel', requirePermission('payments.cancel'), validate({ params: idParamSchema, body: cancelBodySchema }), paymentController.cancelPayment);

router.post('/:id/allocate', requireAnyPermission(['payments.create', 'payments.edit']), validate({ params: idParamSchema, body: allocateBodySchema }), paymentController.allocatePayment);
router.post('/:id/deallocate', requireAnyPermission(['payments.create', 'payments.edit']), validate({ params: idParamSchema, body: deallocateBodySchema }), paymentController.deallocatePayment);

router.get('/:id/pdf', requirePermission('payments.view'), validate({ params: idParamSchema }), paymentController.downloadPdf);
router.post('/:id/attachments', requireAnyPermission(['payments.attachments.upload', 'payments.create']), validate({ params: idParamSchema }), upload.single('file'), paymentController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['payments.attachments.upload', 'payments.edit', 'payments.create']), validate({ params: attParamSchema }), paymentController.deleteAttachment);
router.get('/:id/attachments/:attId/url', requireAnyPermission(['payments.attachments.view', 'payments.view']), validate({ params: attParamSchema }), paymentController.getAttachmentUrls);

module.exports = router;
