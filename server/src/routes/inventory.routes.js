const express = require('express');
const { z } = require('zod');
const inventoryController = require('../controllers/inventory.controller');
const stockDocumentRoutes = require('./stockDocument.routes');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid ID') });
const productParamSchema = z.object({ productId: z.string().uuid('Invalid product ID') });

const docLineSchema = z.object({
  productId: z.string().uuid('Invalid productId'),
  quantity: decimalOrNumber,
  unit: z.enum(['KG', 'QUINTAL', 'TON', 'BAG']).optional(),
  bagWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const overviewQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  lowOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  nonZeroOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

const ledgerQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  movementType: z.preprocess(
    emptyToUndefined,
    z.enum(['OPENING', 'PICKUP_RECEIPT', 'PURCHASE_RETURN', 'DISPATCH', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'REVERSAL']).optional()
  ),
  sourceType: z.preprocess(
    emptyToUndefined,
    z.enum(['PICKUP', 'PURCHASE_RETURN', 'PURCHASE_CANCEL', 'STOCK_DOCUMENT', 'REVERSAL']).optional()
  ),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const dispatchSchema = z.object({
  documentDate: z.string().trim().regex(isoDateRegex, 'documentDate must be YYYY-MM-DD'),
  warehouseId: z.string().uuid('Invalid warehouseId'),
  reason: z.string().trim().min(3, 'Dispatch reason is required').max(500),
  reference: z.string().trim().max(120).nullable().optional(),
  lines: z.array(docLineSchema).min(1, 'At least one line is required'),
});

const transferSchema = z.object({
  documentDate: z.string().trim().regex(isoDateRegex, 'documentDate must be YYYY-MM-DD'),
  fromWarehouseId: z.string().uuid('Invalid fromWarehouseId'),
  toWarehouseId: z.string().uuid('Invalid toWarehouseId'),
  reason: z.string().trim().max(500).optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  lines: z.array(docLineSchema).min(1, 'At least one line is required'),
});

const openingStockSchema = z.object({
  documentDate: z.string().trim().regex(isoDateRegex, 'documentDate must be YYYY-MM-DD'),
  warehouseId: z.string().uuid('Invalid warehouseId'),
  reason: z.string().trim().max(500).optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  lines: z.array(docLineSchema).min(1, 'At least one line is required'),
});

const adjustmentSchema = z.object({
  documentDate: z.string().trim().regex(isoDateRegex, 'documentDate must be YYYY-MM-DD'),
  warehouseId: z.string().uuid('Invalid warehouseId'),
  direction: z.enum(['IN', 'OUT']),
  reason: z.string().trim().min(3, 'Adjustment reason is required').max(500),
  reference: z.string().trim().max(120).nullable().optional(),
  submit: z.boolean().optional(),
  comment: z.string().trim().max(500).nullable().optional(),
  lines: z.array(docLineSchema).min(1, 'At least one line is required'),
});

const submitBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
});

const approveBodySchema = z.object({
  comment: z.string().trim().max(500).nullable().optional(),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const commentRequiredSchema = z.object({
  comment: z.string().trim().min(3, 'Comment must be at least 3 characters').max(500),
  expectedLevelNo: z.coerce.number().int().positive().optional(),
});

const thresholdUpsertSchema = z.object({
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  productId: z.string().uuid('Invalid productId'),
  minStockKg: decimalOrNumber,
  isActive: z.boolean().optional(),
});

const thresholdListQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
});

const alertListQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  status: z.preprocess(emptyToUndefined, z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']).optional()),
  activeOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
});

const updateInventorySettingsSchema = z.object({
  inventory: z
    .object({
      enabled: z.boolean().optional(),
      allowNegativeStock: z.boolean().optional(),
      lowStockCheckIntervalMinutes: z.coerce.number().int().min(1).max(1440).optional(),
      overdueCheckIntervalMinutes: z.coerce.number().int().min(1).max(1440).optional(),
    })
    .optional(),
  pickups: z
    .object({
      varianceFlagPercent: z.coerce.number().min(0).max(100).optional(),
      varianceFlagKg: z.coerce.number().min(0).max(100000).optional(),
      weighbridgeToleranceKg: z.coerce.number().min(0).max(10000).optional(),
      overdueAfterDays: z.coerce.number().int().min(0).max(365).optional(),
      enforceVehicleSingleActive: z.boolean().optional(),
      attachmentMaxMb: z.coerce.number().positive().max(50).optional(),
    })
    .optional(),
  versions: z
    .object({
      inventory: z.coerce.number().int().positive().optional(),
      pickups: z.coerce.number().int().positive().optional(),
    })
    .optional(),
});

router.use(authenticate);

// Stock documents sub-router BEFORE /:productId
router.use('/documents', stockDocumentRoutes);

router.get('/', requirePermission('inventory.view'), validate({ query: overviewQuerySchema }), inventoryController.listStock);
router.get('/by-warehouse', requirePermission('inventory.view'), validate({ query: overviewQuerySchema }), inventoryController.listStockByWarehouse);
router.get('/ledger', requirePermission('inventory.ledger.view'), validate({ query: ledgerQuerySchema }), inventoryController.getStockLedger);
router.get('/movements/summary', requirePermission('inventory.ledger.view'), validate({ query: ledgerQuerySchema }), inventoryController.getMovementSummary);
router.get('/verify', requireAnyPermission(['inventory.ledger.view', 'inventory.view']), inventoryController.verifyBalances);

router.post('/dispatches', idempotency, requirePermission('inventory.dispatch'), validate({ body: dispatchSchema }), inventoryController.createDispatch);
router.post('/transfers', idempotency, requirePermission('inventory.transfer'), validate({ body: transferSchema }), inventoryController.createTransfer);
router.post('/opening-stock', idempotency, requirePermission('inventory.openingstock.post'), validate({ body: openingStockSchema }), inventoryController.createOpeningStock);

router.post('/adjustments', idempotency, requirePermission('inventory.adjustment.create'), validate({ body: adjustmentSchema }), inventoryController.createAdjustment);
router.post('/adjustments/:id/submit', idempotency, requirePermission('inventory.adjustment.create'), validate({ params: idParamSchema, body: submitBodySchema }), inventoryController.submitAdjustment);
router.post('/adjustments/:id/approve', requirePermission('inventory.adjustment.approve'), validate({ params: idParamSchema, body: approveBodySchema }), inventoryController.approveAdjustment);
router.post('/adjustments/:id/reject', requirePermission('inventory.adjustment.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), inventoryController.rejectAdjustment);
router.post('/adjustments/:id/return', requirePermission('inventory.adjustment.approve'), validate({ params: idParamSchema, body: commentRequiredSchema }), inventoryController.returnAdjustment);

router.get('/thresholds', requirePermission('inventory.view'), validate({ query: thresholdListQuerySchema }), inventoryController.listThresholds);
router.put('/thresholds', requirePermission('inventory.thresholds.manage'), validate({ body: thresholdUpsertSchema }), inventoryController.upsertThreshold);

router.get('/alerts', requirePermission('inventory.view'), validate({ query: alertListQuerySchema }), inventoryController.listAlerts);
router.post('/alerts/check', requireAnyPermission(['inventory.thresholds.manage', 'inventory.view']), inventoryController.runAlertsCheck);
router.post('/alerts/:id/acknowledge', requireAnyPermission(['inventory.thresholds.manage', 'inventory.edit']), validate({ params: idParamSchema }), inventoryController.acknowledgeAlert);

router.get('/settings', requirePermission('inventory.settings.manage'), inventoryController.getInventorySettings);
router.put('/settings', requirePermission('inventory.settings.manage'), validate({ body: updateInventorySettingsSchema }), inventoryController.updateInventorySettings);

// Must stay LAST after all named routes
router.get('/:productId', requirePermission('inventory.view'), validate({ params: productParamSchema }), inventoryController.getProductStockDetail);

module.exports = router;
