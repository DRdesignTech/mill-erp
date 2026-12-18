const express = require('express');
const { z } = require('zod');
const booksController = require('../controllers/books.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const boolString = z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional());

const VALID_VOUCHER_TYPES = new Set([
  'MANUAL_JOURNAL',
  'CONTRA',
  'OPENING_BALANCE',
  'PURCHASE',
  'PURCHASE_RETURN',
  'SALES_INVOICE',
  'SALES_RETURN',
  'RECEIPT',
  'PAYMENT',
  'EXPENSE',
  'CREDIT_NOTE',
  'DEBIT_NOTE',
  'REVERSAL',
  'CLOSING',
]);

const voucherTypesFilterSchema = z.preprocess(
  emptyToUndefined,
  z.string().trim().refine(
    (val) => val.split(',').every((t) => VALID_VOUCHER_TYPES.has(t.trim().toUpperCase())),
    { message: 'Invalid voucherType filter' }
  ).optional()
);

const dayBookQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  voucherType: voucherTypesFilterSchema,
  accountId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid accountId').optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid partyId').optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  includeClosing: boolString,
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const cashBookQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  includeClosing: boolString,
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const bankBookQuerySchema = z.object({
  bankAccountId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid bankAccountId').optional()),
  accountId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid accountId').optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  includeClosing: boolString,
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const generalLedgerQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  groupId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid groupId').optional()),
  nature: z.preprocess(emptyToUndefined, z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']).optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  hideZero: boolString,
  includeClosing: boolString,
});

const accountStatementParamsSchema = z.object({
  id: z.string().uuid('Invalid accountId'),
});

const accountStatementQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  includeClosing: boolString,
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

router.use(authenticate);

const requireBooksAccess = requirePermission('books.view');

router.get('/day-book', requireBooksAccess, validate({ query: dayBookQuerySchema }), booksController.getDayBook);
router.get('/cash-book', requireBooksAccess, validate({ query: cashBookQuerySchema }), booksController.getCashBook);
router.get('/bank-book', requireBooksAccess, validate({ query: bankBookQuerySchema }), booksController.getBankBook);
router.get('/general-ledger', requireBooksAccess, validate({ query: generalLedgerQuerySchema }), booksController.getGeneralLedger);
router.get(
  '/accounts/:id/statement',
  requireBooksAccess,
  validate({ params: accountStatementParamsSchema, query: accountStatementQuerySchema }),
  booksController.getAccountStatement
);

module.exports = router;
