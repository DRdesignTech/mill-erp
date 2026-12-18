const express = require('express');
const { z } = require('zod');
const financialsController = require('../controllers/financials.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const boolString = z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional());

const profitLossQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  compareFrom: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'compareFrom must be YYYY-MM-DD').optional()),
  compareTo: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'compareTo must be YYYY-MM-DD').optional()),
  includeClosing: boolString,
});

const drilldownQuerySchema = z.object({
  accountId: z.string().uuid('Valid accountId is required'),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  includeClosing: boolString,
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

const balanceSheetQuerySchema = z.object({
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'asOn must be YYYY-MM-DD').optional()),
  compareAsOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'compareAsOn must be YYYY-MM-DD').optional()),
  includeClosing: boolString,
});

router.use(authenticate);

router.get('/profit-and-loss', requirePermission('financials.view'), validate({ query: profitLossQuerySchema }), financialsController.getProfitAndLoss);
router.get('/profit-and-loss/drill-down', requirePermission('financials.view'), validate({ query: drilldownQuerySchema }), financialsController.getProfitAndLossDrilldown);
router.get('/balance-sheet', requirePermission('financials.view'), validate({ query: balanceSheetQuerySchema }), financialsController.getBalanceSheet);

module.exports = router;
