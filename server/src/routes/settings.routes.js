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
      gstScheme: z.enum(['REGULAR', 'COMPOSITION', 'UNREGISTERED']).optional(),
      termsAndConditions: z.string().trim().max(2000).nullable().optional(),
      signatureName: z.string().trim().max(120).nullable().optional(),
      logoStorageKey: z.string().trim().max(255).nullable().optional(),
      defaultBankAccountId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  operations: z
    .object({
      financialYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
      bagWeightKg: z.coerce.number().positive().max(200).optional(),
      makerCheckerEnabled: z.boolean().optional(),
      superAdminOnlyMode: z.boolean().optional(),
    })
    .optional(),
  purchase: z
    .object({
      commissionDirection: z.enum(['ADD', 'DEDUCT']).optional(),
      allowFutureDate: z.boolean().optional(),
      roundNetPayableToRupee: z.boolean().optional(),
      attachmentMaxMb: z.coerce.number().positive().max(50).optional(),
      chargeAccountCodes: z
        .object({
          LOADING: z.string().trim().min(2).max(20).optional(),
          TRANSPORTATION: z.string().trim().min(2).max(20).optional(),
          LABOUR: z.string().trim().min(2).max(20).optional(),
          COMMISSION: z.string().trim().min(2).max(20).optional(),
          OTHER: z.string().trim().min(2).max(20).optional(),
        })
        .optional(),
    })
    .optional(),
  approval: z
    .object({
      ownerCanOverride: z.boolean().optional(),
      reminderHours: z.coerce.number().int().min(1).max(720).optional(),
      escalateHours: z.coerce.number().int().min(1).max(2160).optional(),
    })
    .optional(),
  app: z
    .object({
      timezone: z.string().trim().min(2).max(60).optional(),
    })
    .optional(),
  notifications: z
    .object({
      retentionDays: z.coerce.number().int().min(7).max(3650).optional(),
    })
    .optional(),
  dashboard: z
    .object({
      cacheSeconds: z.coerce.number().int().min(0).max(300).optional(),
    })
    .optional(),
  reports: z
    .object({
      maxRangeDays: z.coerce.number().int().min(1).max(3650).optional(),
      syncExportRows: z.coerce.number().int().min(10).max(10000).optional(),
      pdfMaxRows: z.coerce.number().int().min(10).max(20000).optional(),
      exportRetentionHours: z.coerce.number().int().min(1).max(720).optional(),
      exportsPerHour: z.coerce.number().int().min(1).max(1000).optional(),
    })
    .optional(),
  modules: z
    .object({
      production: z.object({ enabled: z.boolean().optional() }).optional(),
    })
    .optional(),
  import: z
    .object({
      maxFileMb: z.coerce.number().positive().max(100).optional(),
      maxFilesPerUpload: z.coerce.number().int().positive().max(50).optional(),
      maxSheetsPerFile: z.coerce.number().int().positive().max(30).optional(),
      maxRowsPerFile: z.coerce.number().int().positive().max(50000).optional(),
      maxColumnsPerSheet: z.coerce.number().int().positive().max(200).optional(),
      maxUncompressedMb: z.coerce.number().positive().max(1000).optional(),
      minHeaderScore: z.coerce.number().int().min(1).max(20).optional(),
      calculationToleranceRupees: z.union([z.string().trim(), z.number()]).optional(),
      rateOutlierPercent: z.coerce.number().min(0).max(1000).optional(),
      afterApprove: z.enum(['SUBMIT', 'DRAFT']).optional(),
      requireDifferentApprover: z.boolean().optional(),
      workerStaleLockSeconds: z.coerce.number().int().min(10).max(3600).optional(),
    })
    .optional(),
  pickups: z
    .object({
      varianceFlagPercent: z.coerce.number().min(0).max(100).optional(),
      varianceFlagKg: z.coerce.number().min(0).max(100000).optional(),
      weighbridgeToleranceKg: z.coerce.number().min(0).max(10000).optional(),
      overdueAfterDays: z.coerce.number().int().min(0).max(365).optional(),
      enforceVehicleSingleActive: z.boolean().optional(),
      attachmentMaxMb: z.coerce.number().positive().max(50).optional(),
    })
    .optional(),
  inventory: z
    .object({
      enabled: z.boolean().optional(),
      allowNegativeStock: z.boolean().optional(),
      lowStockCheckIntervalMinutes: z.coerce.number().int().min(1).max(1440).optional(),
      overdueCheckIntervalMinutes: z.coerce.number().int().min(1).max(1440).optional(),
    })
    .optional(),
  sales: z
    .object({
      chargesTaxable: z.boolean().optional(),
      allowFutureDate: z.boolean().optional(),
      roundGrandTotalToRupee: z.boolean().optional(),
      stockCheck: z.enum(['BLOCK', 'WARN']).optional(),
      attachmentMaxMb: z.coerce.number().positive().max(50).optional(),
      maxAttachmentsPerDoc: z.coerce.number().int().positive().max(50).optional(),
      duplicateWindowMinutes: z.coerce.number().int().min(0).max(1440).optional(),
      shareDefaultDays: z.coerce.number().int().min(1).max(365).optional(),
    })
    .optional(),
  finance: z
    .object({
      allowFutureDate: z.boolean().optional(),
      attachmentMaxMb: z.coerce.number().positive().max(50).optional(),
      maxAttachmentsPerDoc: z.coerce.number().int().positive().max(50).optional(),
      blockNegativeCash: z.boolean().optional(),
      overdueStages: z.array(z.coerce.number().int().min(0).max(365)).min(1).optional(),
    })
    .optional(),
  books: z
    .object({
      showAdvancesSeparately: z.boolean().optional(),
    })
    .optional(),
  bank: z
    .object({
      dateWindowDays: z.coerce.number().int().min(0).max(60).optional(),
      maxStatementRows: z.coerce.number().int().min(100).max(100000).optional(),
      autoApproveHighConfidence: z.boolean().optional(),
      segregationOfDuties: z.boolean().optional(),
      unmatchedAlertDays: z.coerce.number().int().min(1).max(365).optional(),
      pdfEnabled: z.boolean().optional(),
      chargeKeywords: z.array(z.string().trim().min(1).max(80)).optional(),
      interestKeywords: z.array(z.string().trim().min(1).max(80)).optional(),
    })
    .optional(),
  versions: z
    .object({
      company: z.coerce.number().int().positive().optional(),
      operations: z.coerce.number().int().positive().optional(),
      purchase: z.coerce.number().int().positive().optional(),
      approval: z.coerce.number().int().positive().optional(),
      import: z.coerce.number().int().positive().optional(),
      pickups: z.coerce.number().int().positive().optional(),
      inventory: z.coerce.number().int().positive().optional(),
      sales: z.coerce.number().int().positive().optional(),
      finance: z.coerce.number().int().positive().optional(),
      books: z.coerce.number().int().positive().optional(),
      bank: z.coerce.number().int().positive().optional(),
    })
    .optional(),
});

router.use(authenticate, requirePermission('admin.settings'));

router.get('/', settingsController.getSettings);
router.put('/', validate({ body: updateSettingsSchema }), settingsController.updateSettings);

module.exports = router;
