const express = require('express');
const { z } = require('zod');
const notificationController = require('../controllers/notification.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const CATEGORIES = ['IMPORT', 'APPROVAL', 'PURCHASE', 'PICKUP', 'STOCK', 'PAYMENT', 'SALES', 'BANK', 'SYSTEM'];

const idParamSchema = z.object({ id: z.string().uuid('Invalid notification ID') });

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  unread: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  category: z.preprocess(emptyToUndefined, z.enum(CATEGORIES).optional()),
  severity: z.preprocess(emptyToUndefined, z.enum(['INFO', 'WARNING', 'CRITICAL']).optional()),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const readAllBodySchema = z.object({
  category: z.preprocess(emptyToUndefined, z.enum(CATEGORIES).nullable().optional()),
}).optional().default({});

const updatePreferencesSchema = z.object({
  preferences: z.array(
    z.object({
      category: z.enum(CATEGORIES),
      inApp: z.boolean().optional(),
      email: z.boolean().optional(),
    })
  ).min(1),
});

const updateRuleSchema = z.object({
  version: z.coerce.number().int().positive().optional(),
  enabled: z.boolean().optional(),
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL']).optional(),
  titleTemplate: z.string().trim().min(2).max(200).optional(),
  bodyTemplate: z.string().trim().min(2).max(1000).optional(),
  recipientSpec: z.record(z.string(), z.any()).optional(),
  groupWindowMinutes: z.coerce.number().int().min(1).max(1440).nullable().optional(),
  reminderHours: z.coerce.number().int().min(1).max(720).nullable().optional(),
});

router.use(authenticate);

// User-scoped endpoints (strictly scoped to req.user.id)
router.get('/', requirePermission('notifications.view'), validate({ query: listQuerySchema }), notificationController.list);
router.get('/count', requirePermission('notifications.view'), notificationController.count);
router.post('/read-all', requirePermission('notifications.view'), validate({ body: readAllBodySchema }), notificationController.markAllRead);
router.get('/preferences', requirePermission('notifications.view'), notificationController.getPreferences);
router.patch('/preferences', requirePermission('notifications.view'), validate({ body: updatePreferencesSchema }), notificationController.updatePreferences);

// Admin rule endpoints (before /:id so /rules isn't matched as :id)
router.get('/rules', requirePermission('notifications.rules.manage'), notificationController.listRules);
router.patch('/rules/:id', requirePermission('notifications.rules.manage'), validate({ params: idParamSchema, body: updateRuleSchema }), notificationController.updateRule);

router.post('/:id/read', requirePermission('notifications.view'), validate({ params: idParamSchema }), notificationController.markRead);
router.post('/:id/dismiss', requirePermission('notifications.view'), validate({ params: idParamSchema }), notificationController.dismiss);

module.exports = router;
