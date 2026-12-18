const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const bankController = require('../controllers/bank.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(env.MAX_UPLOAD_BYTES, 25 * 1024 * 1024),
    files: 1,
  },
});

const idParamSchema = z.object({ id: z.string().uuid('Invalid UUID') });

const uploadBodySchema = z.object({
  companyBankAccountId: z.string().uuid('Valid companyBankAccountId is required'),
  templateId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  pdfPassword: z.preprocess(emptyToUndefined, z.string().max(120).optional()),
});

const statementListQuery = z.object({
  companyBankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.string().trim().optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
});

const rowsQuerySchema = z.object({
  matchStatus: z.preprocess(emptyToUndefined, z.enum(['UNMATCHED', 'SUGGESTED', 'MATCHED', 'IGNORED', 'VOUCHER_CREATED']).optional()),
  direction: z.preprocess(emptyToUndefined, z.enum(['DR', 'CR']).optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const reprocessBodySchema = z.object({
  templateId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  columnMapping: z.record(z.string(), z.number().int().min(0)).optional(),
  headerRowIndex: z.coerce.number().int().min(0).optional(),
  dateFormat: z.enum(['DMY', 'MDY']).optional().default('DMY'),
  saveTemplateName: z.preprocess(emptyToUndefined, z.string().trim().min(2).max(120).optional()),
  pdfPassword: z.preprocess(emptyToUndefined, z.string().max(120).optional()),
});

const reasonBodySchema = z.object({
  reason: z.string().trim().min(3, 'Reason (min 3 characters) is required').max(500),
});

const optionalReasonSchema = z.object({
  reason: z.string().trim().max(500).optional(),
}).optional().default({});

const editRowSchema = z.object({
  txnDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  valueDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
  description: z.string().trim().min(1).max(1000).optional(),
  rawReference: z.string().trim().max(255).nullable().optional(),
  reason: z.string().trim().min(3, 'Reason (min 3 characters) is required').max(500),
});

const createVoucherSchema = z.object({
  voucherType: z.enum(['RECEIPT', 'PAYMENT', 'EXPENSE', 'CONTRA', 'MANUAL_JOURNAL']),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  payeeType: z.enum(['VENDOR', 'CUSTOMER']).optional(),
  payeeName: z.string().trim().max(160).optional(),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  counterAccountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  paymentMode: z.string().trim().max(30).optional(),
  description: z.string().trim().max(1000).optional(),
  remarks: z.string().trim().max(500).optional(),
});

const manualMatchSchema = z.object({
  statementId: z.string().uuid('Valid statementId is required'),
  bankRowIds: z.array(z.string().uuid()).min(1, 'At least one bankRowId is required'),
  bookItems: z.array(
    z.object({
      bookEntityType: z.enum(['RECEIPT', 'PAYMENT', 'EXPENSE', 'JOURNAL_ENTRY']),
      bookEntityId: z.string().uuid(),
    })
  ).min(1, 'At least one bookItem is required'),
  reason: z.string().trim().max(500).optional(),
});

const recQuerySchema = z.object({
  bankAccountId: z.string().uuid('Valid bankAccountId is required'),
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const recSummaryQuerySchema = z.object({
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const recItemsQuerySchema = z.object({
  bankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  statementId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  direction: z.preprocess(emptyToUndefined, z.enum(['DR', 'CR']).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const createTemplateSchema = z.object({
  companyBankAccountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  bankName: z.string().trim().max(120).optional(),
  name: z.string().trim().min(2).max(120),
  columnMapping: z.record(z.string(), z.number().int().min(0)),
  headerRowIndex: z.coerce.number().int().min(0).optional(),
  dateFormat: z.enum(['DMY', 'MDY']).optional().default('DMY'),
});

const createAliasSchema = z.object({
  aliasText: z.string().trim().min(2).max(160),
  partyId: z.string().uuid('Valid partyId is required'),
});

router.use(authenticate);

// Statements
router.post('/statements', requirePermission('bank.statements.upload'), upload.single('file'), validate({ body: uploadBodySchema }), bankController.uploadStatement);
router.get('/statements', requirePermission('bank.statements.view'), validate({ query: statementListQuery }), bankController.listStatements);
router.get('/statements/:id', requirePermission('bank.statements.view'), validate({ params: idParamSchema }), bankController.getStatement);
router.get('/statements/:id/rows', requirePermission('bank.statements.view'), validate({ params: idParamSchema, query: rowsQuerySchema }), bankController.listStatementRows);
router.post('/statements/:id/reprocess', requirePermission('bank.statements.upload'), validate({ params: idParamSchema, body: reprocessBodySchema }), bankController.reprocessStatement);
router.post('/statements/:id/match', requireAnyPermission(['bank.match.approve', 'bank.match.manual']), validate({ params: idParamSchema }), bankController.runStatementMatching);
router.get('/statements/:id/matches', requirePermission('bank.match.view'), validate({ params: idParamSchema }), bankController.listStatementMatches);
router.post('/statements/:id/commit', requirePermission('bank.statements.commit'), idempotency, validate({ params: idParamSchema }), bankController.commitStatement);
router.post('/statements/:id/discard', requirePermission('bank.statements.discard'), validate({ params: idParamSchema, body: reasonBodySchema }), bankController.discardStatement);

// Statement Rows
router.patch('/rows/:id', requirePermission('bank.rows.edit'), validate({ params: idParamSchema, body: editRowSchema }), bankController.editRow);
router.post('/rows/:id/ignore', requirePermission('bank.rows.ignore'), validate({ params: idParamSchema, body: reasonBodySchema }), bankController.ignoreRow);
router.post('/rows/:id/create-voucher', requirePermission('bank.voucher.create'), idempotency, validate({ params: idParamSchema, body: createVoucherSchema }), bankController.createVoucherFromRow);

// Matches
router.post('/matches/manual', requirePermission('bank.match.manual'), idempotency, validate({ body: manualMatchSchema }), bankController.manualMatch);
router.post('/matches/:id/approve', requirePermission('bank.match.approve'), idempotency, validate({ params: idParamSchema }), bankController.approveMatch);
router.post('/matches/:id/reject', requirePermission('bank.match.approve'), validate({ params: idParamSchema, body: optionalReasonSchema }), bankController.rejectMatch);
router.post('/matches/:id/unmatch', requirePermission('bank.unmatch'), idempotency, validate({ params: idParamSchema, body: reasonBodySchema }), bankController.unmatch);

// Reconciliation Reports & Queues
router.get('/reconciliation', requirePermission('bank.reports.view'), validate({ query: recQuerySchema }), bankController.getReconciliationReport);
router.get('/reconciliation/summary', requirePermission('bank.reports.view'), validate({ query: recSummaryQuerySchema }), bankController.getReconciliationSummary);
router.get('/reconciliation/book-items', requirePermission('bank.reports.view'), validate({ query: recItemsQuerySchema }), bankController.getBookItems);
router.get('/reconciliation/bank-items', requirePermission('bank.reports.view'), validate({ query: recItemsQuerySchema }), bankController.getBankItems);
router.post('/reconciliation/aging-check', requirePermission('bank.reports.view'), bankController.runAgingCheck);

// Templates & Party Aliases
router.get('/templates', requireAnyPermission(['bank.templates.manage', 'bank.statements.view']), bankController.listTemplates);
router.post('/templates', requirePermission('bank.templates.manage'), validate({ body: createTemplateSchema }), bankController.createTemplate);
router.delete('/templates/:id', requirePermission('bank.templates.manage'), validate({ params: idParamSchema }), bankController.deleteTemplate);
router.get('/party-aliases', requireAnyPermission(['bank.templates.manage', 'bank.match.view']), bankController.listAliases);
router.post('/party-aliases', requirePermission('bank.templates.manage'), validate({ body: createAliasSchema }), bankController.createAlias);

module.exports = router;
