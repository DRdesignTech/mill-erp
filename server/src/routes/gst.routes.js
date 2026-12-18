const express = require('express');
const { z } = require('zod');
const gstController = require('../controllers/gst.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const monthRegex = /^\d{4}-\d{2}$/;

const baseGstQuerySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  month: z.preprocess(emptyToUndefined, z.string().trim().regex(monthRegex, 'month must be YYYY-MM').optional()),
  partyId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid partyId').optional()),
  supplyType: z.preprocess(emptyToUndefined, z.enum(['INTRA_STATE', 'INTER_STATE']).optional()),
  category: z.preprocess(emptyToUndefined, z.enum(['B2B', 'B2C']).optional()),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
});

router.use(authenticate);

router.get('/sales-register', requirePermission('gst.view'), validate({ query: baseGstQuerySchema }), gstController.getSalesRegister);
router.get('/purchase-register', requirePermission('gst.view'), validate({ query: baseGstQuerySchema }), gstController.getPurchaseRegister);
router.get('/hsn-summary', requirePermission('gst.view'), validate({ query: baseGstQuerySchema }), gstController.getHsnSummary);
router.get('/summary', requirePermission('gst.view'), validate({ query: baseGstQuerySchema }), gstController.getSummary);

module.exports = router;
