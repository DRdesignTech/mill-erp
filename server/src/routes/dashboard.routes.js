const express = require('express');
const { z } = require('zod');
const dashboardController = require('../controllers/dashboard.controller');
const authenticate = require('../middlewares/authenticate');
const validate = require('../middlewares/validate');

const router = express.Router();
const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const querySchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'from must be YYYY-MM-DD').optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'to must be YYYY-MM-DD').optional()),
  asOn: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'asOn must be YYYY-MM-DD').optional()),
});

const keyParamSchema = z.object({
  key: z.string().trim().min(2).max(60),
});

router.use(authenticate);

router.get('/', validate({ query: querySchema }), dashboardController.getDashboard);
router.get('/analytics', validate({ query: querySchema }), dashboardController.getAnalytics);
router.get('/widgets/:key', validate({ params: keyParamSchema, query: querySchema }), dashboardController.getWidget);

module.exports = router;
