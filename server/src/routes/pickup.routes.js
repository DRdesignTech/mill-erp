const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const env = require('../configs/env');
const pickupController = require('../controllers/pickup.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, requireAnyPermission } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(env.MAX_UPLOAD_BYTES, 50 * 1024 * 1024),
    files: 1,
  },
});

const emptyToUndefined = (v) => (v === '' ? undefined : v);
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalOrNumber = z.union([z.string().trim().min(1), z.number()]);

const idParamSchema = z.object({ id: z.string().uuid('Invalid pickup ID') });
const attachmentParamsSchema = z.object({
  id: z.string().uuid('Invalid pickup ID'),
  attId: z.string().uuid('Invalid attachment ID'),
});

const pickupLineInputSchema = z.object({
  purchaseLineId: z.string().uuid('Invalid purchaseLineId'),
  orderedQuantity: decimalOrNumber.optional(),
  quantity: decimalOrNumber.optional(),
});

const createPickupSchema = z.object({
  purchaseId: z.string().uuid('Invalid purchaseId'),
  warehouseId: z.string().uuid('Invalid warehouseId'),
  pickupDate: z.string().trim().regex(isoDateRegex, 'pickupDate must be YYYY-MM-DD'),
  expectedDeliveryDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'expectedDeliveryDate must be YYYY-MM-DD').nullable().optional()),
  pickupPersonName: z.string().trim().min(2, 'pickupPersonName is required').max(120),
  pickupPersonMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  transporterId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  vehicleId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).nullable().optional()),
  driverName: z.preprocess(emptyToUndefined, z.string().trim().max(120).nullable().optional()),
  driverMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  lines: z.array(pickupLineInputSchema).min(1, 'At least one pickup line is required'),
});

const updatePickupSchema = z.object({
  version: z.coerce.number().int().positive('version is required'),
  warehouseId: z.string().uuid().optional(),
  pickupDate: z.string().trim().regex(isoDateRegex).optional(),
  expectedDeliveryDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).nullable().optional()),
  pickupPersonName: z.string().trim().min(2).max(120).optional(),
  pickupPersonMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  transporterId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  vehicleId: z.preprocess(emptyToUndefined, z.string().uuid().nullable().optional()),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).nullable().optional()),
  driverName: z.preprocess(emptyToUndefined, z.string().trim().max(120).nullable().optional()),
  driverMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  lines: z.array(pickupLineInputSchema).min(1).optional(),
});

const stepTransitionSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).nullable().optional()),
  driverName: z.preprocess(emptyToUndefined, z.string().trim().max(120).nullable().optional()),
  driverMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
});

const deliverLineSchema = z.object({
  pickupLineId: z.string().uuid('Invalid pickupLineId'),
  actualQuantity: decimalOrNumber,
  varianceReason: z.string().trim().max(500).nullable().optional(),
});

const deliverSchema = z.object({
  deliveryDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex, 'deliveryDate must be YYYY-MM-DD').optional()),
  weighbridgeSlipNumber: z.preprocess(emptyToUndefined, z.string().trim().max(60).nullable().optional()),
  grossWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  tareWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  lines: z.array(deliverLineSchema).min(1, 'Delivered line quantities are required'),
});

const correctReceiptSchema = z.object({
  reason: z.string().trim().min(3, 'Correction reason (min 3 chars) is required').max(500),
  correctionDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  weighbridgeSlipNumber: z.preprocess(emptyToUndefined, z.string().trim().max(60).nullable().optional()),
  grossWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  tareWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  lines: z.array(deliverLineSchema).min(1, 'Corrected line quantities are required'),
});

const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason (min 3 chars) is required').max(500),
});

const genericStatusSchema = z.object({
  status: z.enum(['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED']),
  note: z.string().trim().max(500).nullable().optional(),
  reason: z.string().trim().max(500).nullable().optional(),
  vehicleNumber: z.preprocess(emptyToUndefined, z.string().trim().max(30).nullable().optional()),
  driverName: z.preprocess(emptyToUndefined, z.string().trim().max(120).nullable().optional()),
  driverMobile: z.preprocess(emptyToUndefined, z.string().trim().max(20).nullable().optional()),
  deliveryDate: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  weighbridgeSlipNumber: z.preprocess(emptyToUndefined, z.string().trim().max(60).nullable().optional()),
  grossWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  tareWeightKg: z.preprocess(emptyToUndefined, decimalOrNumber.nullable().optional()),
  remarks: z.string().trim().max(500).nullable().optional(),
  lines: z.array(deliverLineSchema).optional(),
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  q: z.string().optional(),
  scope: z.preprocess(emptyToUndefined, z.enum(['mine', 'all']).optional()),
  purchaseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  transporterId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['PENDING', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED']).optional()),
  varianceOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  overdueOnly: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  pickupPerson: z.string().optional(),
  vehicleNumber: z.string().optional(),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
});

const historyQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  from: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  to: z.preprocess(emptyToUndefined, z.string().trim().regex(isoDateRegex).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['PENDING', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED']).optional()),
  warehouseId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  vendorId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  productId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  pickupPerson: z.string().optional(),
  vehicleNumber: z.string().optional(),
});

router.use(authenticate);

// Summary & history routes BEFORE /:id
router.get('/summary', requireAnyPermission(['pickups.history.view', 'pickups.view']), validate({ query: historyQuerySchema }), pickupController.getSummary);
router.get('/history/by-person', requirePermission('pickups.history.view'), validate({ query: historyQuerySchema }), pickupController.getHistoryByPerson);
router.get('/history/by-vehicle', requirePermission('pickups.history.view'), validate({ query: historyQuerySchema }), pickupController.getHistoryByVehicle);
router.get('/history/by-vendor', requirePermission('pickups.history.view'), validate({ query: historyQuerySchema }), pickupController.getHistoryByVendor);
router.get('/history/by-product', requirePermission('pickups.history.view'), validate({ query: historyQuerySchema }), pickupController.getHistoryByProduct);

router.get('/', requireAnyPermission(['pickups.view', 'pickups.view.all']), validate({ query: listQuerySchema }), pickupController.listPickups);
router.post('/', idempotency, requirePermission('pickups.create'), validate({ body: createPickupSchema }), pickupController.createPickup);
router.get('/:id', requireAnyPermission(['pickups.view', 'pickups.view.all']), validate({ params: idParamSchema }), pickupController.getPickupById);
router.patch('/:id', requireAnyPermission(['pickups.update', 'pickups.edit']), validate({ params: idParamSchema, body: updatePickupSchema }), pickupController.updatePickup);

router.post('/:id/mark-picked-up', requireAnyPermission(['pickups.update', 'pickups.edit']), validate({ params: idParamSchema, body: stepTransitionSchema }), pickupController.markPickedUp);
router.post('/:id/mark-in-transit', requireAnyPermission(['pickups.update', 'pickups.edit']), validate({ params: idParamSchema, body: stepTransitionSchema }), pickupController.markInTransit);
router.post('/:id/status', requireAnyPermission(['pickups.update', 'pickups.edit', 'pickups.receive', 'pickups.cancel']), validate({ params: idParamSchema, body: genericStatusSchema }), pickupController.changeStatus);
router.post('/:id/deliver', idempotency, requirePermission('pickups.receive'), validate({ params: idParamSchema, body: deliverSchema }), pickupController.deliverPickup);
router.post('/:id/cancel', requirePermission('pickups.cancel'), validate({ params: idParamSchema, body: cancelSchema }), pickupController.cancelPickup);
router.post('/:id/correct-receipt', idempotency, requirePermission('pickups.receipt.correct'), validate({ params: idParamSchema, body: correctReceiptSchema }), pickupController.correctDeliveredReceipt);

router.post('/:id/attachments', requireAnyPermission(['pickups.update', 'pickups.edit', 'pickups.receive']), validate({ params: idParamSchema }), upload.single('file'), pickupController.uploadAttachment);
router.delete('/:id/attachments/:attId', requireAnyPermission(['pickups.update', 'pickups.edit', 'pickups.receive']), validate({ params: attachmentParamsSchema }), pickupController.deleteAttachment);

module.exports = router;
