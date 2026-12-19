const express = require('express');
const { z } = require('zod');
const documentController = require('../controllers/document.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const { DOCUMENT_TYPES } = require('../configs/constants');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().trim().max(40).optional(),
  q: z.string().trim().max(120).optional(),
  category: z.preprocess(emptyToUndefined, z.enum(DOCUMENT_TYPES).optional()),
  linkedType: z.preprocess(emptyToUndefined, z.string().trim().max(40).optional()),
  linkedNumber: z.preprocess(emptyToUndefined, z.string().trim().max(60).optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  uploadedById: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  mimeType: z.preprocess(emptyToUndefined, z.string().trim().max(60).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const docIdParamSchema = z.object({
  id: z.string().trim().min(5).max(80),
});

const entityParamsSchema = z.object({
  type: z.string().trim().min(2).max(40),
  id: z.string().trim().min(2).max(80),
});

router.use(authenticate);

// Summary before /:id
router.get('/summary', requirePermission('documents.summary.view'), documentController.summary);
router.get('/by-entity/:type/:id', requirePermission('documents.view'), validate({ params: entityParamsSchema }), documentController.byEntity);

router.get('/', requirePermission('documents.view'), validate({ query: listQuerySchema }), documentController.list);
router.get('/:id', requirePermission('documents.view'), validate({ params: docIdParamSchema }), documentController.getById);
router.get('/:id/preview', requirePermission('documents.view'), validate({ params: docIdParamSchema }), documentController.preview);
router.get('/:id/download', requirePermission('documents.view'), validate({ params: docIdParamSchema }), documentController.download);

module.exports = router;
