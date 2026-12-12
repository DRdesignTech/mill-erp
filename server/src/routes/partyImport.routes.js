const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const partyImportController = require('../controllers/partyImport.controller');
const partyImportService = require('../services/partyImport.service');
const authenticate = require('../middlewares/authenticate');
const { getPermissionsForRole } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const { AppError } = require('../utils/errors');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.IMPORT_MAX_UPLOAD_BYTES,
    files: 1,
  },
});

const typeQuerySchema = z.object({
  type: z.enum(['VENDOR', 'CUSTOMER']),
});

const idParamSchema = z.object({
  id: z.string().uuid('Invalid import batch ID'),
});

const emptyToUndefined = (v) => (v === '' ? undefined : v);

const rowsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  status: z.preprocess(emptyToUndefined, z.enum(['VALID', 'ERROR', 'DUPLICATE', 'COMMITTED']).optional()),
});

async function assertImportPermission(req, type) {
  if (!req.userPermissions) {
    req.userPermissions = await getPermissionsForRole(req.user.roleId);
  }
  const perms = req.userPermissions;
  const importKey = type === 'CUSTOMER' ? 'customers.import' : 'vendors.import';
  if (!perms.has(importKey)) {
    throw new AppError('FORBIDDEN', `Missing required permission: ${importKey}`);
  }
}

async function guardTemplate(req, _res, next) {
  try {
    await assertImportPermission(req, req.validatedQuery.type);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function guardUpload(req, _res, next) {
  try {
    const rawType = String(req.body?.type || '').trim().toUpperCase();
    if (rawType !== 'VENDOR' && rawType !== 'CUSTOMER') {
      return next(new AppError('VALIDATION_ERROR', 'type must be VENDOR or CUSTOMER', [
        { field: 'type', message: 'Expected VENDOR or CUSTOMER' },
      ]));
    }
    req.validatedImportType = rawType;
    await assertImportPermission(req, rawType);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function guardBatch(req, _res, next) {
  try {
    const batch = await partyImportService.getImportBatch(req.params.id);
    await assertImportPermission(req, batch.type);
    req.importBatch = batch;
    return next();
  } catch (err) {
    return next(err);
  }
}

router.use(authenticate);

router.get('/template', validate({ query: typeQuerySchema }), guardTemplate, partyImportController.downloadTemplate);
router.post('/', upload.single('file'), guardUpload, partyImportController.uploadImport);
router.get('/:id', validate({ params: idParamSchema }), guardBatch, partyImportController.getBatch);
router.get('/:id/rows', validate({ params: idParamSchema, query: rowsQuerySchema }), guardBatch, partyImportController.listRows);
router.get('/:id/errors.csv', validate({ params: idParamSchema }), guardBatch, partyImportController.downloadErrorsCsv);
router.post('/:id/commit', validate({ params: idParamSchema }), guardBatch, partyImportController.commitBatch);

module.exports = router;
