const express = require('express');
const { z } = require('zod');
const activityController = require('../controllers/activity.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();

const activityQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  userId: z.string().uuid().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  action: z.string().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

router.use(authenticate, requirePermission('admin.activity'));

router.get('/', validate({ query: activityQuerySchema }), activityController.listActivity);

module.exports = router;
