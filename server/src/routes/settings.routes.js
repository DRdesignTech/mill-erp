const express = require('express');
const { z } = require('zod');
const settingsController = require('../controllers/settings.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const updateSettingsSchema = z.object({
  company: z
    .object({
      companyName: z.string().trim().min(2).max(160).optional(),
      legalName: z.string().trim().max(200).optional(),
      gstin: z.string().trim().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN format').optional(),
      pan: z.string().trim().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Invalid PAN format').optional(),
      state: z.string().trim().max(80).optional(),
      stateCode: z.string().trim().regex(/^\d{2}$/, 'State code must be 2 digits').optional(),
      address: z.string().trim().max(300).optional(),
      phone: z.string().trim().max(20).optional(),
      email: z.string().trim().email().max(160).optional(),
    })
    .optional(),
  operations: z
    .object({
      financialYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
      bagWeightKg: z.coerce.number().positive().max(200).optional(),
      makerCheckerEnabled: z.boolean().optional(),
    })
    .optional(),
  versions: z
    .object({
      company: z.coerce.number().int().positive().optional(),
      operations: z.coerce.number().int().positive().optional(),
    })
    .optional(),
});

router.use(authenticate, requirePermission('admin.settings'));

router.get('/', settingsController.getSettings);
router.put('/', validate({ body: updateSettingsSchema }), settingsController.updateSettings);

module.exports = router;
