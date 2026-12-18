const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const expenseController = require('../controllers/expense.controller');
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

const idParamSchema = z.object({ id: z.string().uuid('Invalid expense ID') });
const attParamSchema = z.object({
  id: z.string().uuid('Invalid expense ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const categoryListQuerySchema = z.object({
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

const createCategorySchema = z.object({
  code: z.string().trim().min(2).max(30).optional(),
  name: z.string().trim().min(2).max(120),
  accountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  description: z.string().trim().max(500).nullable().optional(),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

const createExpenseSchema = z.object({
  expenseDate: z.string().trim().regex(isoDateRegex, 'expenseDate must be YYYY-MM-DD'),
  categoryId: z.string().uuid('Invalid categoryId'),
  payeeName: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().min(2, 'description is required').max(1000),
  amount: decimalOrNumber,
  gstApplicable: z.boolean().optional().default(false),
  gstRate: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  isInterState: z.boolean().optional().default(false),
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

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  paymentMode: z.preprocess(emptyToUndefined, z.enum(['CASH', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED']).optional()),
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

router.use(authenticate);

// Categories under /expenses/categories (and also exported separately for /expense-categories)
router.get('/categories', requireAnyPermission(['expenses.view', 'expenses.create']), validate({ query: categoryListQuerySchema }), expenseController.listCategories);
router.post('/categories', requireAnyPermission(['finance.settings.manage', 'admin.settings']), validate({ body: createCategorySchema }), expenseController.createCategory);
router.patch('/categories/:id', requireAnyPermission(['finance.settings.manage', 'admin.settings']), validate({ params: idParamSchema, body: updateCategorySchema }), expenseController.updateCategory);

router.post('/', idempotency, requirePermission('expenses.create'), validate({ body: createExpenseSchema }), expenseController.createExpense);
router.get('/', requirePermission('expenses.view'), validate({ query: listQuerySchema }), expenseController.listExpenses);
router.get('/:id', requirePermission('expenses.view'), validate({ params: idParamSchema }), expenseController.getExpense);

router.post('/:id/submit', requirePermission('expenses.create'), validate({ params: idParamSchema, body: submitBodySchema }), expenseController.submitExpense);
router.post('/:id/approve', requirePermission('expenses.approve'), validate({ params: idParamSchema, body: approveBodySchema }), expenseController.approveExpense);
router.post('/:id/reject', requirePermission('expenses.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), expenseController.rejectExpense);
router.post('/:id/cancel', requirePermission('expenses.cancel'), validate({ params: idParamSchema, body: cancelBodySchema }), expenseController.cancelExpense);

router.post('/:id/attachments', requireAnyPermission(['expenses.attachments.upload', 'expenses.create']), validate({ params: idParamSchema }), upload.single('file'), expenseController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['expenses.attachments.upload', 'expenses.create']), validate({ params: attParamSchema }), expenseController.deleteAttachment);
router.get('/:id/attachments/:attId/url', requireAnyPermission(['expenses.attachments.view', 'expenses.view']), validate({ params: attParamSchema }), expenseController.getAttachmentUrls);
router.get('/:id/attachments/:attId/preview', requireAnyPermission(['expenses.attachments.view', 'expenses.view']), validate({ params: attParamSchema }), expenseController.previewAttachment);
router.get('/:id/attachments/:attId/download', requireAnyPermission(['expenses.attachments.view', 'expenses.view']), validate({ params: attParamSchema }), expenseController.downloadAttachment);

const categoryRouter = express.Router();
categoryRouter.use(authenticate);
categoryRouter.get('/', requireAnyPermission(['expenses.view', 'expenses.create']), validate({ query: categoryListQuerySchema }), expenseController.listCategories);
categoryRouter.post('/', requireAnyPermission(['finance.settings.manage', 'admin.settings']), validate({ body: createCategorySchema }), expenseController.createCategory);
categoryRouter.patch('/:id', requireAnyPermission(['finance.settings.manage', 'admin.settings']), validate({ params: idParamSchema, body: updateCategorySchema }), expenseController.updateCategory);

module.exports = {
  expenseRouter: router,
  expenseCategoryRouter: categoryRouter,
};
