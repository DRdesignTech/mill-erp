const express = require('express');
const { z } = require('zod');
const lookupController = require('../controllers/lookup.controller');
const authenticate = require('../middlewares/authenticate');
const { requireAnyPermission, getPermissionsForRole } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const { AppError } = require('../utils/errors');

const router = express.Router();

const emptyToUndefined = (v) => (v === '' ? undefined : v);

const partyLookupQuery = z.object({
  type: z.preprocess(emptyToUndefined, z.enum(['VENDOR', 'CUSTOMER', 'TRANSPORTER']).optional()),
  q: z.string().optional(),
});

const productLookupQuery = z.object({
  q: z.string().optional(),
  categoryId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
});

const vehicleLookupQuery = z.object({
  transporterId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  q: z.string().optional(),
});

async function guardPartyLookup(req, _res, next) {
  try {
    if (!req.userPermissions) {
      req.userPermissions = await getPermissionsForRole(req.user.roleId);
    }
    const perms = req.userPermissions;
    const canVendors = perms.has('vendors.view') || perms.has('purchases.view') || perms.has('purchases.create') || perms.has('pickups.view') || perms.has('pickups.create');
    const canCustomers = perms.has('customers.view') || perms.has('sales.view') || perms.has('sales.create');

    const requested = req.validatedQuery?.type;
    if (requested) {
      const ok = requested === 'CUSTOMER' ? canCustomers : canVendors;
      if (!ok) {
        return next(new AppError('FORBIDDEN', `Missing permission to look up ${requested} parties`));
      }
      req.allowedPartyTypes = [requested];
      return next();
    }

    const allowed = [];
    if (canVendors) allowed.push('VENDOR', 'TRANSPORTER');
    if (canCustomers) allowed.push('CUSTOMER');
    if (allowed.length === 0) {
      return next(new AppError('FORBIDDEN', 'Missing permission to look up parties'));
    }
    req.allowedPartyTypes = allowed;
    return next();
  } catch (err) {
    return next(err);
  }
}

router.use(authenticate);

router.get('/parties', validate({ query: partyLookupQuery }), guardPartyLookup, lookupController.lookupParties);
router.get(
  '/products',
  requireAnyPermission(['inventory.view', 'purchases.view', 'purchases.create', 'sales.view', 'sales.create', 'pickups.view']),
  validate({ query: productLookupQuery }),
  lookupController.lookupProducts
);
router.get(
  '/warehouses',
  requireAnyPermission(['inventory.view', 'purchases.view', 'sales.view', 'pickups.view']),
  lookupController.lookupWarehouses
);
router.get(
  '/vehicles',
  requireAnyPermission(['pickups.view', 'pickups.create', 'vendors.view', 'inventory.view']),
  validate({ query: vehicleLookupQuery }),
  lookupController.lookupVehicles
);
router.get(
  '/vendor-types',
  requireAnyPermission(['vendors.view', 'purchases.view', 'purchases.create']),
  lookupController.lookupVendorTypes
);

module.exports = router;
