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

const router = express.Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.get('/me', authenticate, authController.me);

router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.get('/permissions', authenticate, requirePermission('admin.roles'), roleController.listPermissions);
router.use('/activity', activityRoutes);
router.use('/files', fileRoutes);
router.use('/settings', settingsRoutes);

module.exports = router;
