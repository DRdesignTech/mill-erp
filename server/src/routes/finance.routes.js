const express = require('express');
const { z } = require('zod');
const financeController = require('../controllers/finance.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const ruleValueSchema = z.enum(['OPTIONAL', 'RECOMMENDED', 'REQUIRED']);

const updateRulesSchema = z.object({
  rules: z
    .array(
      z.object({
        mode: z.string().trim().min(2).max(30),
        transactionIdRule: ruleValueSchema.optional(),
        rrnRule: ruleValueSchema.optional(),
        utrRule: ruleValueSchema.optional(),
        instrumentNumberRule: ruleValueSchema.optional(),
        isActive: z.boolean().optional(),
        version: z.coerce.number().int().positive().optional(),
      })
    )
    .min(1),
});

const updateProfileSchema = z.object({
  companyName: z.string().trim().min(2).max(160).optional(),
  legalName: z.string().trim().max(200).optional(),
  gstin: z.string().trim().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN format').optional(),
  pan: z.string().trim().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Invalid PAN format').optional(),
  state: z.string().trim().max(80).optional(),
  stateCode: z.string().trim().regex(/^\d{2}$/, 'State code must be 2 digits').optional(),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email().max(160).optional(),
  gstScheme: z.enum(['REGULAR', 'COMPOSITION', 'UNREGISTERED']).optional(),
  termsAndConditions: z.string().trim().max(2000).nullable().optional(),
  signatureName: z.string().trim().max(120).nullable().optional(),
  logoStorageKey: z.string().trim().max(255).nullable().optional(),
  defaultBankAccountId: z.string().uuid().nullable().optional(),
  version: z.coerce.number().int().positive().optional(),
});

router.use(authenticate);

router.get(
  '/payment-mode-rules',
  requireAnyPermission(['finance.settings.manage', 'receipts.view', 'receipts.create', 'payments.view', 'payments.create']),
  financeController.listPaymentModeRules
);
router.patch(
  '/payment-mode-rules',
  requirePermission('finance.settings.manage'),
  validate({ body: updateRulesSchema }),
  financeController.updatePaymentModeRules
);

router.get(
  '/company-profile',
  requireAnyPermission(['finance.settings.manage', 'admin.settings', 'sales.invoice.view', 'sales.view']),
  financeController.getCompanyProfile
);
router.patch(
  '/company-profile',
  requireAnyPermission(['finance.settings.manage', 'admin.settings']),
  validate({ body: updateProfileSchema }),
  financeController.updateCompanyProfile
);

router.post(
  '/overdue-check',
  requireAnyPermission(['finance.settings.manage', 'admin.settings']),
  validate({
    body: z.object({
      asOfDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).optional().default({}),
  }),
  financeController.runOverdueCheck
);

module.exports = router;
