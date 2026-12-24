const express = require('express');
const { z } = require('zod');
const accountingController = require('../controllers/accounting.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, getPermissionsForRole } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');
const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const moneySchema = z.union([
  z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a non-negative decimal with up to 2 decimal places'),
  z.number().nonnegative('Amount must be non-negative').refine(
    (n) => /^\d+(\.\d{1,2})?$/.test(String(n)),
    'Amount cannot have more than 2 decimal places'
  ),
]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid ID') });

const listAccountsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  groupId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  groupCode: z.preprocess(emptyToUndefined, z.string().optional()),
  nature: z.preprocess(emptyToUndefined, z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']).optional()),
  controlType: z.preprocess(emptyToUndefined, z.enum(['NONE', 'DEBTORS', 'CREDITORS']).optional()),
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  allowManualPosting: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

const createAccountSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/, 'Account code must be alphanumeric'),
  name: z.string().trim().min(2).max(160),
  groupId: z.string().uuid('Invalid groupId'),
  parentId: z.string().uuid().nullable().optional(),
  controlType: z.enum(['NONE', 'DEBTORS', 'CREDITORS']).optional(),
  allowManualPosting: z.boolean().optional(),
  normalSide: z.enum(['DEBIT', 'CREDIT']).optional(),
  isActive: z.boolean().optional(),
});

const updateAccountSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/).optional(),
  name: z.string().trim().min(2).max(160).optional(),
  groupId: z.string().uuid().optional(),
  isActive: z.boolean().optional(),
  allowManualPosting: z.boolean().optional(),
  normalSide: z.enum(['DEBIT', 'CREDIT']).optional(),
  version: z.coerce.number().int().positive().optional(),
});

const createFySchema = z.object({
  label: z.string().trim().regex(/^\d{4}-\d{2}$/, 'Format must be YYYY-YY (e.g. 2027-28)').optional(),
  startDate: z.string().trim().regex(isoDateRegex, 'startDate must be YYYY-MM-DD').optional(),
  endDate: z.string().trim().regex(isoDateRegex, 'endDate must be YYYY-MM-DD').optional(),
});

const updateLockDateSchema = z.object({
  lockDate: z.union([
    z.string().trim().regex(isoDateRegex, 'lockDate must be YYYY-MM-DD'),
    z.literal(''),
    z.null(),
  ]),
});

const journalLineInputSchema = z.object({
  accountId: z.string().uuid().optional(),
  accountCode: z.string().trim().min(1).max(20).optional(),
  partyId: z.string().uuid().nullable().optional(),
  debit: moneySchema.optional(),
  credit: moneySchema.optional(),
  narration: z.string().trim().max(500).nullable().optional(),
});

const createJournalSchema = z.object({
  voucherType: z.enum(['MANUAL_JOURNAL', 'CONTRA']).default('MANUAL_JOURNAL'),
  entryDate: z.string().trim().regex(isoDateRegex, 'entryDate must be YYYY-MM-DD'),
  narration: z.string().trim().min(2).max(1000),
  postingKey: z.string().trim().max(160).optional(),
  lines: z.array(journalLineInputSchema).min(2, 'At least 2 lines are required'),
});

const listJournalsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  voucherType: z.preprocess(
    emptyToUndefined,
    z.enum([
      'MANUAL_JOURNAL', 'CONTRA', 'OPENING_BALANCE',
      'PURCHASE', 'PURCHASE_RETURN', 'SALES_INVOICE', 'SALES_RETURN',
      'RECEIPT', 'PAYMENT', 'EXPENSE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'REVERSAL', 'CLOSING',
    ]).optional()
  ),
  sourceType: z.preprocess(emptyToUndefined, z.string().optional()),
  sourceId: z.preprocess(emptyToUndefined, z.string().optional()),
  accountId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  minAmount: z.preprocess(emptyToUndefined, z.string().optional()),
  maxAmount: z.preprocess(emptyToUndefined, z.string().optional()),
});

const reverseJournalSchema = z.object({
  reversalDate: z.string().trim().regex(isoDateRegex, 'reversalDate must be YYYY-MM-DD'),
  reason: z.string().trim().min(3).max(500),
});

const openingBalanceBodySchema = z.object({
  openingDate: z.string().trim().regex(isoDateRegex, 'openingDate must be YYYY-MM-DD').optional(),
  extraLines: z.array(journalLineInputSchema).optional(),
});

const ledgerReportQuerySchema = z.object({
  accountId: z.union([z.string().uuid('Valid accountId is required'), z.literal('ALL')]).optional().default('ALL'),
  accountIds: z.string().trim().optional(),
  from: z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD'),
  to: z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD'),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  includeClosing: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const partyStatementQuerySchema = z.object({
  partyId: z.string().uuid('Valid partyId is required'),
  from: z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD'),
  to: z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD'),
  includeClosing: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const trialBalanceQuerySchema = z.object({
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  includeClosing: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  hideZero: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

async function guardPartyStatementPermission(req, _res, next) {
  try {
    const perms = req.userPermissions || (await getPermissionsForRole(req.user.roleId));
    const partyId = req.validatedQuery.partyId;
    const party = await prisma.party.findUnique({
      where: { id: partyId },
      select: { id: true, type: true },
    });
    if (!party) {
      return next(new AppError('NOT_FOUND', 'Party not found'));
    }
    const partyPerm = party.type === 'CUSTOMER' ? 'customers.view' : 'vendors.view';
    if (!perms.has(partyPerm) && !perms.has('parties.view')) {
      return next(new AppError('FORBIDDEN', `Missing required permission: ${partyPerm}`));
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

router.use(authenticate);

// Chart of Accounts
router.get('/groups', requirePermission('accounting.accounts.view'), accountingController.listGroups);
router.get('/accounts', requirePermission('accounting.accounts.view'), validate({ query: listAccountsQuerySchema }), accountingController.listAccounts);
router.get('/accounts/:id', requirePermission('accounting.accounts.view'), validate({ params: idParamSchema }), accountingController.getAccount);
router.post('/accounts', idempotency, requirePermission('accounting.accounts.manage'), validate({ body: createAccountSchema }), accountingController.createAccount);
router.patch('/accounts/:id', requirePermission('accounting.accounts.manage'), validate({ params: idParamSchema, body: updateAccountSchema }), accountingController.updateAccount);

// Financial Years & Lock Date
router.get('/financial-years', requirePermission('accounting.periods.view'), accountingController.listFinancialYears);
router.post('/financial-years', requirePermission('accounting.periods.manage'), validate({ body: createFySchema }), accountingController.createFinancialYear);
router.post('/financial-years/:id/close', requirePermission('year.close'), idempotency, validate({ params: idParamSchema, body: z.object({ note: z.string().trim().max(500).nullable().optional() }).optional().default({}) }), accountingController.closeFinancialYear);
router.post('/financial-years/:id/reopen', requirePermission('year.reopen'), idempotency, validate({ params: idParamSchema, body: z.object({ reason: z.string().trim().min(5).max(500) }) }), accountingController.reopenFinancialYear);
router.get('/settings', requirePermission('accounting.periods.view'), accountingController.getAccountingSettings);
router.put('/settings/lock-date', requirePermission('accounting.periods.manage'), validate({ body: updateLockDateSchema }), accountingController.updateLockDate);

// Journal & Contra Vouchers
router.post('/journal-entries', idempotency, requirePermission('accounting.journal.create'), validate({ body: createJournalSchema }), accountingController.createJournalEntry);
router.get('/journal-entries', requirePermission('accounting.journal.view'), validate({ query: listJournalsQuerySchema }), accountingController.listJournalEntries);
router.get('/journal-entries/:id', requirePermission('accounting.journal.view'), validate({ params: idParamSchema }), accountingController.getJournalEntry);
router.post('/journal-entries/:id/reverse', requirePermission('accounting.journal.reverse'), validate({ params: idParamSchema, body: reverseJournalSchema }), accountingController.reverseJournalEntry);

// Opening Balances
router.post('/opening-balances/preview', requirePermission('accounting.openingbalances.post'), validate({ body: openingBalanceBodySchema }), accountingController.previewOpeningBalances);
router.post('/opening-balances/post', idempotency, requirePermission('accounting.openingbalances.post'), validate({ body: openingBalanceBodySchema }), accountingController.postOpeningBalances);

const fullPackQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

// Reports
router.get('/reports/ledger', requirePermission('accounting.reports.view'), validate({ query: ledgerReportQuerySchema }), accountingController.getAccountLedgerReport);
router.get('/reports/party-statement', requirePermission('accounting.reports.view'), validate({ query: partyStatementQuerySchema }), guardPartyStatementPermission, accountingController.getPartyStatementReport);
router.get('/reports/trial-balance', requirePermission('accounting.reports.view'), validate({ query: trialBalanceQuerySchema }), accountingController.getTrialBalanceReport);
const asOnQuerySchema = z.object({
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});
const askBodySchema = z.object({
  question: z.string().trim().min(2).max(500),
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

router.get('/reports/full-pack/pdf', requirePermission('accounting.reports.view'), validate({ query: fullPackQuerySchema }), accountingController.downloadFullAccountsPackPdf);
router.get('/reports/full-pack/excel', requirePermission('accounting.reports.view'), validate({ query: fullPackQuerySchema }), accountingController.downloadFullAccountsPackExcel);
router.get('/reports/ca-review', requirePermission('accounting.reports.view'), validate({ query: asOnQuerySchema }), accountingController.getCaReview);
router.get('/reports/mill-intelligence', requirePermission('accounting.reports.view'), validate({ query: asOnQuerySchema }), accountingController.getMillIntelligenceReport);
router.get('/reports/tally-export', requirePermission('accounting.reports.view'), validate({ query: fullPackQuerySchema }), accountingController.downloadTallyXml);
router.post('/ask', requirePermission('accounting.reports.view'), validate({ body: askBodySchema }), accountingController.askAssistant);

module.exports = router;
