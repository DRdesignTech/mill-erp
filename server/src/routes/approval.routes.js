const express = require('express');
const { z } = require('zod');
const approvalController = require('../controllers/approval.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);
const idParamSchema = z.object({ id: z.string().uuid('Invalid policy ID') });

const APPROVAL_ENTITY_TYPES = [
  'PURCHASE',
  'PURCHASE_RETURN',
  'STOCK_ADJUSTMENT',
  'SALES_INVOICE',
  'SALES_RETURN',
  'CREDIT_NOTE',
  'RECEIPT',
  'PAYMENT',
  'EXPENSE',
];

const inboxQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  entityType: z.preprocess(emptyToUndefined, z.enum(APPROVAL_ENTITY_TYPES).optional()),
});

const policyListQuerySchema = z.object({
  entityType: z.preprocess(emptyToUndefined, z.enum(APPROVAL_ENTITY_TYPES).optional()),
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

const levelSchema = z.object({
  levelNo: z.coerce.number().int().positive().optional(),
  approverRoleId: z.string().uuid().optional(),
  approverRoleCode: z.string().trim().min(2).max(32).optional(),
  requireDistinctApprover: z.boolean().optional(),
});

const createPolicySchema = z.object({
  entityType: z.enum(APPROVAL_ENTITY_TYPES),
  name: z.string().trim().min(2).max(160),
  minAmount: decimalOrNumber,
  maxAmount: decimalOrNumber.nullable().optional(),
  isActive: z.boolean().optional(),
  autoApprove: z.boolean().optional(),
  priority: z.coerce.number().int().min(1).max(9999).optional(),
  levels: z.array(levelSchema).optional().default([]),
});

const updatePolicySchema = z.object({
  version: z.coerce.number().int().positive().optional(),
  name: z.string().trim().min(2).max(160).optional(),
  minAmount: decimalOrNumber.optional(),
  maxAmount: decimalOrNumber.nullable().optional(),
  isActive: z.boolean().optional(),
  autoApprove: z.boolean().optional(),
  priority: z.coerce.number().int().min(1).max(9999).optional(),
  levels: z.array(levelSchema).optional(),
});

const APPROVER_PERMS = [
  'purchases.approve',
  'purchases.return.approve',
  'inventory.adjustment.approve',
  'sales.invoice.approve',
  'sales.return.approve',
  'notes.approve',
  'receipts.approve',
  'payments.approve',
  'expenses.approve',
  'imports.approve',
];

router.use(authenticate);

router.get('/inbox', requireAnyPermission(APPROVER_PERMS), validate({ query: inboxQuerySchema }), approvalController.getInbox);
router.get('/inbox/count', requireAnyPermission(APPROVER_PERMS), validate({ query: inboxQuerySchema }), approvalController.getInboxCount);
router.get('/history', requireAnyPermission(APPROVER_PERMS), validate({ query: inboxQuerySchema }), approvalController.getHistory);
router.get('/overview', requireAnyPermission(['approvals.policy.view', 'approvals.policy.manage']), approvalController.getOverview);
router.get('/pending-summary', requireAnyPermission(APPROVER_PERMS), approvalController.getPendingSummary);

router.get('/policies', requirePermission('approvals.policy.manage'), validate({ query: policyListQuerySchema }), approvalController.listPolicies);
router.post('/policies', idempotency, requirePermission('approvals.policy.manage'), validate({ body: createPolicySchema }), approvalController.createPolicy);
router.patch('/policies/:id', requirePermission('approvals.policy.manage'), validate({ params: idParamSchema, body: updatePolicySchema }), approvalController.updatePolicy);
router.post('/policies/:id/deactivate', requirePermission('approvals.policy.manage'), validate({ params: idParamSchema }), approvalController.deactivatePolicy);
router.delete('/policies/:id', requirePermission('approvals.policy.manage'), validate({ params: idParamSchema }), approvalController.deletePolicy);

module.exports = router;
