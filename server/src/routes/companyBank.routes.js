const express = require('express');
const { z } = require('zod');
const companyBankController = require('../controllers/companyBank.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const { IFSC_RE } = require('../utils/partyValidators');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid bank account ID') });
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const normalizeOpeningDate = (v) => {
  if (v === '' || v === null || v === undefined) return v === '' ? null : v;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
    return `${v.trim()}T00:00:00.000Z`;
  }
  return v;
};

const createSchema = z.object({
  label: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(120),
  branch: z.string().trim().max(120).nullable().optional(),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Account number must be 6-20 digits'),
  ifsc: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(IFSC_RE, 'Invalid 11-character IFSC code')),
  upiId: z.string().trim().max(120).nullable().optional(),
  accountType: z.enum(['CURRENT', 'SAVINGS', 'CASH_CREDIT']),
  openingBalance: z.coerce.number().min(0).default(0),
  openingBalanceSide: z.enum(['DR', 'CR']).nullable().optional(),
  openingBalanceDate: z.preprocess(normalizeOpeningDate, z.string().datetime({ offset: true }).nullable().optional()),
  isDefault: z.boolean().optional(),
}).superRefine((data, ctx) => {
  if (Number(data.openingBalance) > 0 && !data.openingBalanceSide) {
    ctx.addIssue({
      code: 'custom',
      path: ['openingBalanceSide'],
      message: 'openingBalanceSide (DR or CR) is required when openingBalance > 0',
    });
  }
});

const updateSchema = z.object({
  label: z.string().trim().min(2).max(120).optional(),
  bankName: z.string().trim().min(2).max(120).optional(),
  branch: z.string().trim().max(120).nullable().optional(),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/, 'Account number must be 6-20 digits').optional(),
  ifsc: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(IFSC_RE, 'Invalid 11-character IFSC code'))
    .optional(),
  upiId: z.string().trim().max(120).nullable().optional(),
  accountType: z.enum(['CURRENT', 'SAVINGS', 'CASH_CREDIT']).optional(),
  openingBalance: z.coerce.number().min(0).optional(),
  openingBalanceSide: z.enum(['DR', 'CR']).nullable().optional(),
  openingBalanceDate: z.preprocess(normalizeOpeningDate, z.string().datetime({ offset: true }).nullable().optional()),
  version: z.coerce.number().int().positive().optional(),
});

router.use(authenticate);

router.get('/', requirePermission('bank.view'), validate({ query: listQuerySchema }), companyBankController.listCompanyBankAccounts);
router.post('/', requireAnyPermission(['bank.create', 'bank.approve']), validate({ body: createSchema }), companyBankController.createCompanyBankAccount);
router.patch('/:id', requireAnyPermission(['bank.create', 'bank.approve']), validate({ params: idParamSchema, body: updateSchema }), companyBankController.updateCompanyBankAccount);
router.post('/:id/make-default', requireAnyPermission(['bank.create', 'bank.approve']), validate({ params: idParamSchema }), companyBankController.makeDefaultCompanyBankAccount);
router.post('/:id/deactivate', requireAnyPermission(['bank.create', 'bank.approve']), validate({ params: idParamSchema }), companyBankController.deactivateCompanyBankAccount);
router.post('/:id/activate', requireAnyPermission(['bank.create', 'bank.approve']), validate({ params: idParamSchema }), companyBankController.activateCompanyBankAccount);
router.delete('/:id', requireAnyPermission(['bank.create', 'bank.approve']), validate({ params: idParamSchema }), companyBankController.deleteCompanyBankAccount);

module.exports = router;
