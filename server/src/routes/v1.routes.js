const express = require('express');
const authenticate = require('../middlewares/authenticate');
const { requirePermission } = require('../middlewares/requirePermission');
const authController = require('../controllers/auth.controller');
const roleController = require('../controllers/role.controller');
const healthRoutes = require('./health.routes');
const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const roleRoutes = require('./role.routes');
const activityRoutes = require('./activity.routes');
const fileRoutes = require('./file.routes');
const settingsRoutes = require('./settings.routes');
const vendorTypeRoutes = require('./vendorType.routes');
const productCategoryRoutes = require('./productCategory.routes');
const productRoutes = require('./product.routes');
const warehouseRoutes = require('./warehouse.routes');
const companyBankRoutes = require('./companyBank.routes');
const partyImportRoutes = require('./partyImport.routes');
const partyRoutes = require('./party.routes');
const lookupRoutes = require('./lookup.routes');
const accountingRoutes = require('./accounting.routes');
const purchaseRoutes = require('./purchase.routes');
const purchaseReturnRoutes = require('./purchaseReturn.routes');
const approvalRoutes = require('./approval.routes');
const purchaseImportRoutes = require('./purchaseImport.routes');
const pickupRoutes = require('./pickup.routes');
const inventoryRoutes = require('./inventory.routes');
// Register M5 inventory/pickup hooks on M3 approval/cancellation pipelines and M4 job queue
require('../services/inventory/m5PurchaseHooks');
require('../services/inventory/inventoryJobWorker');
const purchaseController = require('../controllers/purchase.controller');
const validate = require('../middlewares/validate');
const { z } = require('zod');

const router = express.Router();

// M0 routes
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.get('/me', authenticate, authController.me);
router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.get('/permissions', authenticate, requirePermission('admin.roles'), roleController.listPermissions);
router.use('/activity', activityRoutes);
router.use('/files', fileRoutes);
router.use('/settings', settingsRoutes);

// M1 Master Data routes (mount /parties/import before /parties/:id)
router.use('/vendor-types', vendorTypeRoutes);
router.use('/product-categories', productCategoryRoutes);
router.use('/products', productRoutes);
router.use('/warehouses', warehouseRoutes);
router.use('/company-bank-accounts', companyBankRoutes);
router.use('/parties/import', partyImportRoutes);
router.use('/parties', partyRoutes);
router.use('/lookups', lookupRoutes);

// M2 Accounting Core routes
router.use('/accounting', accountingRoutes);

// M3 Purchases, Returns, Approvals & History routes
router.use('/purchases', purchaseRoutes);
router.use('/purchase-returns', purchaseReturnRoutes);
router.use('/approvals', approvalRoutes);

// M4 Excel Automation routes
router.use('/imports/purchases', purchaseImportRoutes);

// M5 Pickup & Inventory routes
router.use('/pickups', pickupRoutes);
router.use('/stock', inventoryRoutes);
router.get(
  '/vendors/:id/purchase-history',
  authenticate,
  requirePermission('purchases.history.view'),
  validate({
    params: z.object({ id: z.string().uuid('Invalid vendor ID') }),
    query: z.object({
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().max(100).optional(),
      from: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      to: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
    }),
  }),
  purchaseController.getVendorPurchaseHistory
);

module.exports = router;
