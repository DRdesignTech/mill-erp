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

module.exports = router;
