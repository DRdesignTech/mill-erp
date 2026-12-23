const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const { IMPORT_FIELD_KEYS } = require('../utils/importSynonyms');
const purchaseImportController = require('../controllers/purchaseImport.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(env.MAX_UPLOAD_BYTES || 0, 25 * 1024 * 1024),
    files: 25,
  },
});

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const uuidParam = (name = 'id') => z.object({ [name]: z.string().uuid(`Invalid ${name}`) });

const uploadBodySchema = z.object({
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid vendorId').optional()),
  templateId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid templateId').optional()),
  defaultDate: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'defaultDate must be YYYY-MM-DD').optional()),
  groupingMode: z.preprocess(emptyToUndefined, z.enum(['PER_ROW', 'BY_BILL_NUMBER', 'BY_VENDOR_DATE']).optional()),
  note: z.string().trim().max(500).optional(),
  confirmDuplicateFile: z.union([z.boolean(), z.enum(['true', 'false', '1', '0'])]).optional(),
});

const columnMapValue = z.union([z.number().int().min(0), z.string().trim().min(1), z.null()]);
const applyMappingSchema = z.object({
  headerRow: z.number().int().min(1).max(30).optional(),
  headerEndRow: z.number().int().min(1).max(30).optional(),
  columnMapping: z.record(z.string(), columnMapValue).optional(),
  sheets: z.record(z.string(), z.any()).optional(),
  groupingMode: z.enum(['PER_ROW', 'BY_BILL_NUMBER', 'BY_VENDOR_DATE']).optional(),
  dateFormat: z.enum(['DMY', 'MDY', 'ISO']).optional(),
  defaultVendorId: z.string().uuid().nullable().optional(),
  defaultDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  defaultUnit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  rateUnitDefault: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  rowOverrides: z.record(z.string(), z.record(z.string(), z.array(z.any()))).optional(),
  saveAsTemplate: z.boolean().optional(),
  templateName: z.string().trim().min(2).max(160).optional(),
  templateColumnMap: z.record(z.string(), z.string()).optional(),
});

const editRowSchema = z.object({
  version: z.number().int().min(1).optional(),
  vendorId: z.string().uuid().nullable().optional(),
  vendorName: z.string().trim().max(200).nullable().optional(),
  purchaseDate: z.union([z.string().trim(), z.number()]).nullable().optional(),
  billNumber: z.string().trim().max(80).nullable().optional(),
  productId: z.string().uuid().nullable().optional(),
  productName: z.string().trim().max(200).nullable().optional(),
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  bagWeightKg: z.union([z.string(), z.number()]).nullable().optional(),
  quantity: z.union([z.string(), z.number()]).nullable().optional(),
  rate: z.union([z.string(), z.number()]).nullable().optional(),
  rateUnit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  amount: z.union([z.string(), z.number()]).nullable().optional(),
  loading: z.union([z.string(), z.number()]).nullable().optional(),
  transportation: z.union([z.string(), z.number()]).nullable().optional(),
  labour: z.union([z.string(), z.number()]).nullable().optional(),
  commission: z.union([z.string(), z.number()]).nullable().optional(),
  otherExpenses: z.union([z.string(), z.number()]).nullable().optional(),
  netAmount: z.union([z.string(), z.number()]).nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const matchRowSchema = z.object({
  vendorId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  remember: z.boolean().optional(),
});

const approveGroupSchema = z.object({
  acknowledgeWarnings: z.boolean().optional(),
  useCalculated: z.boolean().optional(),
  confirmDuplicate: z.boolean().optional(),
});

const bulkApproveSchema = z.object({
  includeWarnings: z.boolean().optional(),
  acknowledgeWarnings: z.boolean().optional(),
  useCalculated: z.boolean().optional(),
  confirmDuplicate: z.boolean().optional(),
});

const templateCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  vendorId: z.string().uuid().nullable().optional(),
  sheetNamePattern: z.string().trim().max(120).nullable().optional(),
  headerRow: z.number().int().min(1).max(30).optional(),
  columnMap: z.record(z.string(), z.string()),
  dateFormat: z.enum(['DMY', 'MDY', 'ISO']).optional(),
  groupingMode: z.enum(['PER_ROW', 'BY_BILL_NUMBER', 'BY_VENDOR_DATE']).optional(),
  defaultUnit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  rateUnitDefault: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).nullable().optional(),
  vendorSource: z.enum(['COLUMN', 'SHEET_HEADER_BLOCK', 'FILE_VENDOR', 'SHEET_NAME', 'FILE_NAME']).optional(),
  isActive: z.boolean().optional(),
});

const templateUpdateSchema = templateCreateSchema.partial().extend({
  version: z.number().int().min(1).optional(),
});

const synonymCreateSchema = z.object({
  fieldKey: z.enum(IMPORT_FIELD_KEYS),
  synonym: z.string().trim().min(1).max(120),
  language: z.enum(['EN', 'HINGLISH']).optional(),
});

router.use(authenticate);

// Limits & sample template
router.get('/limits', requirePermission('imports.purchases.view'), purchaseImportController.getLimits);
router.get('/sample-template', requirePermission('imports.purchases.view'), purchaseImportController.downloadSampleTemplate);

// Templates CRUD (mounted BEFORE :id routes)
router.get('/templates', requirePermission('imports.purchases.view'), purchaseImportController.listTemplates);
router.post('/templates', requirePermission('imports.templates.manage'), validate({ body: templateCreateSchema }), purchaseImportController.createTemplate);
router.patch('/templates/:id', requirePermission('imports.templates.manage'), validate({ params: uuidParam('id'), body: templateUpdateSchema }), purchaseImportController.updateTemplate);
router.delete('/templates/:id', requirePermission('imports.templates.manage'), validate({ params: uuidParam('id') }), purchaseImportController.deleteTemplate);

// Aliases CRUD
router.get('/aliases/vendors', requirePermission('imports.purchases.view'), purchaseImportController.listVendorAliases);
router.post(
  '/aliases/vendors',
  requirePermission('imports.aliases.manage'),
  validate({
    body: z.object({
      partyId: z.string().uuid().optional(),
      vendorId: z.string().uuid().optional(),
      alias: z.string().trim().min(1).max(200),
    }),
  }),
  purchaseImportController.createVendorAlias
);
router.delete('/aliases/vendors/:id', requirePermission('imports.aliases.manage'), validate({ params: uuidParam('id') }), purchaseImportController.deleteVendorAlias);

router.get('/aliases/products', requirePermission('imports.purchases.view'), purchaseImportController.listProductAliases);
router.post(
  '/aliases/products',
  requirePermission('imports.aliases.manage'),
  validate({
    body: z.object({
      productId: z.string().uuid(),
      alias: z.string().trim().min(1).max(200),
    }),
  }),
  purchaseImportController.createProductAlias
);
router.delete('/aliases/products/:id', requirePermission('imports.aliases.manage'), validate({ params: uuidParam('id') }), purchaseImportController.deleteProductAlias);

// Synonyms CRUD
router.get('/synonyms', requirePermission('imports.purchases.view'), purchaseImportController.listSynonyms);
router.post('/synonyms', requirePermission('imports.templates.manage'), validate({ body: synonymCreateSchema }), purchaseImportController.createSynonym);
router.delete('/synonyms/:id', requirePermission('imports.templates.manage'), validate({ params: uuidParam('id') }), purchaseImportController.deleteSynonym);

// Upload & batches
router.post(
  '/upload',
  requirePermission('imports.purchases.upload'),
  idempotency,
  upload.any(),
  validate({ body: uploadBodySchema }),
  purchaseImportController.uploadBatch
);
router.get('/batches', requirePermission('imports.purchases.view'), purchaseImportController.listBatches);
router.get('/batches/:id', requirePermission('imports.purchases.view'), validate({ params: uuidParam('id') }), purchaseImportController.getBatchById);

// File inspection, mapping, groups & downloads
router.get('/files/:id', requirePermission('imports.purchases.view'), validate({ params: uuidParam('id') }), purchaseImportController.getFileById);
router.get('/files/:id/preview', requirePermission('imports.purchases.review'), validate({ params: uuidParam('id') }), purchaseImportController.getFilePreview);
router.post('/files/:id/mapping', requirePermission('imports.purchases.review'), validate({ params: uuidParam('id'), body: applyMappingSchema }), purchaseImportController.applyMapping);
router.post(
  '/files/:id/reprocess',
  requirePermission('imports.purchases.review'),
  validate({ params: uuidParam('id'), body: z.object({ groupingMode: z.enum(['PER_ROW', 'BY_BILL_NUMBER', 'BY_VENDOR_DATE']).optional() }).optional() }),
  purchaseImportController.reprocessFile
);
router.post('/files/:id/cancel', requirePermission('imports.purchases.review'), validate({ params: uuidParam('id') }), purchaseImportController.cancelFile);
router.delete('/files/:id', validate({ params: uuidParam('id') }), purchaseImportController.deleteFile);
router.get('/files/:id/groups', requirePermission('imports.purchases.view'), validate({ params: uuidParam('id') }), purchaseImportController.listGroups);
router.post(
  '/files/:id/approve-bulk',
  requirePermission('imports.purchases.approve'),
  idempotency,
  validate({ params: uuidParam('id'), body: bulkApproveSchema.optional() }),
  purchaseImportController.bulkApproveFile
);
router.get('/files/:id/original', requirePermission('imports.purchases.download'), validate({ params: uuidParam('id') }), purchaseImportController.downloadOriginalFile);
router.get('/files/:id/error-report', requirePermission('imports.purchases.download'), validate({ params: uuidParam('id') }), purchaseImportController.downloadErrorReport);

// Group & row review actions
router.get('/groups/:groupId', requirePermission('imports.purchases.view'), validate({ params: uuidParam('groupId') }), purchaseImportController.getGroupById);
router.patch('/rows/:rowId', requirePermission('imports.purchases.review'), validate({ params: uuidParam('rowId'), body: editRowSchema }), purchaseImportController.editRow);
router.post('/rows/:rowId/match', requirePermission('imports.purchases.review'), validate({ params: uuidParam('rowId'), body: matchRowSchema }), purchaseImportController.matchRowEntity);
router.post('/groups/:groupId/skip', requirePermission('imports.purchases.review'), validate({ params: uuidParam('groupId') }), purchaseImportController.skipGroup);
router.post('/groups/:groupId/unskip', requirePermission('imports.purchases.review'), validate({ params: uuidParam('groupId') }), purchaseImportController.unskipGroup);
router.post(
  '/groups/:groupId/reject',
  requirePermission('imports.purchases.review'),
  validate({ params: uuidParam('groupId'), body: z.object({ reason: z.string().trim().min(3, 'Reject reason required').max(500) }) }),
  purchaseImportController.rejectGroup
);
router.post('/groups/:groupId/revalidate', requirePermission('imports.purchases.review'), validate({ params: uuidParam('groupId') }), purchaseImportController.revalidateGroup);
router.post(
  '/groups/:groupId/approve',
  requirePermission('imports.purchases.approve'),
  idempotency,
  validate({ params: uuidParam('groupId'), body: approveGroupSchema.optional() }),
  purchaseImportController.approveGroup
);

module.exports = router;
