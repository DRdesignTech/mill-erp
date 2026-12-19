const express = require('express');
const { z } = require('zod');
const reportController = require('../controllers/report.controller');
const { baseFiltersSchema } = require('../services/reports/reportRegistry');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const keyParamSchema = z.object({ key: z.string().trim().min(2).max(80) });
const exportBodySchema = z.object({
  format: z.enum(['xlsx', 'csv', 'pdf']),
  sync: z.boolean().optional().default(true),
  filters: baseFiltersSchema.optional().default({}),
});

router.use(authenticate);

router.get('/', requirePermission('reports.view'), reportController.listReports);
router.get('/:key', requirePermission('reports.view'), validate({ params: keyParamSchema, query: baseFiltersSchema }), reportController.runReport);
router.post('/:key/export', idempotency, requirePermission('reports.export'), validate({ params: keyParamSchema, body: exportBodySchema }), reportController.exportReport);

module.exports = router;
