const express = require('express');
const { z } = require('zod');
const accountingController = require('../controllers/accounting.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const idParamSchema = z.object({ id: z.string().uuid('Invalid financial year ID') });

const createFySchema = z.object({
  label: z.string().trim().min(4).max(20).optional(),
  startDate: z.string().trim().regex(isoDateRegex).optional(),
  endDate: z.string().trim().regex(isoDateRegex).optional(),
});

const closeBodySchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
}).optional().default({});

const reopenBodySchema = z.object({
  reason: z.string().trim().min(5, 'Reopen reason (min 5 characters) is required').max(500),
});

router.use(authenticate);

router.get('/', requirePermission('accounting.periods.view'), accountingController.listFinancialYears);
router.post('/', requirePermission('accounting.periods.manage'), idempotency, validate({ body: createFySchema }), accountingController.createFinancialYear);
router.post('/:id/close', requirePermission('year.close'), idempotency, validate({ params: idParamSchema, body: closeBodySchema }), accountingController.closeFinancialYear);
router.post('/:id/reopen', requirePermission('year.reopen'), idempotency, validate({ params: idParamSchema, body: reopenBodySchema }), accountingController.reopenFinancialYear);

module.exports = router;
