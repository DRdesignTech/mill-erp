const express = require('express');
const { z } = require('zod');
const salesInvoiceController = require('../controllers/salesInvoice.controller');
const { publicShareLimiter } = require('../middlewares/rateLimit');
const validate = require('../middlewares/validate');

const router = express.Router();

const tokenParamSchema = z.object({
  token: z.string().trim().min(16, 'Invalid share token').max(128),
});

router.get('/invoices/:token', publicShareLimiter, validate({ params: tokenParamSchema }), salesInvoiceController.downloadPublicShare);

module.exports = router;
