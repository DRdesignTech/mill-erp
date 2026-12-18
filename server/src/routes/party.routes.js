const express = require('express');
const { z } = require('zod');
const partyController = require('../controllers/party.controller');
const purchaseController = require('../controllers/purchase.controller');
const authenticate = require('../middlewares/authenticate');
const { requirePermission, getPermissionsForRole } = require('../middlewares/requirePermission');
const validate = require('../middlewares/validate');
const idempotency = require('../middlewares/idempotency');
const { prisma } = require('../lib/prisma');
const { AppError } = require('../utils/errors');
const {
  createPartySchema,
  updatePartySchema,
  partyBankBodySchema,
  updatePartyBankSchema,
  partyVehicleSchema,
} = require('../utils/partyValidators');

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid('Invalid party ID') });
const bankIdParamSchema = z.object({
  id: z.string().uuid('Invalid party ID'),
  bankId: z.string().uuid('Invalid bank account ID'),
});
const vehicleIdParamSchema = z.object({
  id: z.string().uuid('Invalid party ID'),
  vehicleId: z.string().uuid('Invalid vehicle ID'),
});

const emptyToUndefined = (v) => (v === '' ? undefined : v);

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  q: z.string().optional(),
  type: z.preprocess(emptyToUndefined, z.enum(['VENDOR', 'CUSTOMER', 'TRANSPORTER']).optional()),
  isActive: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  vendorTypeId: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  state: z.preprocess(emptyToUndefined, z.string().optional()),
});

function requiredKeyForType(type, action) {
  return type === 'CUSTOMER' ? `customers.${action}` : `vendors.${action}`;
}

async function ensurePermissionsLoaded(req) {
  if (!req.userPermissions) {
    req.userPermissions = await getPermissionsForRole(req.user.roleId);
  }
  return req.userPermissions;
}

async function guardListParties(req, _res, next) {
  try {
    const perms = await ensurePermissionsLoaded(req);
    const requestedType = req.validatedQuery?.type;

    if (requestedType) {
      const key = requiredKeyForType(requestedType, 'view');
      if (!perms.has(key)) {
        return next(new AppError('FORBIDDEN', `Missing required permission: ${key}`));
      }
      req.allowedPartyTypes = [requestedType];
      return next();
    }

    const allowed = [];
    if (perms.has('vendors.view')) allowed.push('VENDOR', 'TRANSPORTER');
    if (perms.has('customers.view')) allowed.push('CUSTOMER');

    if (allowed.length === 0) {
      return next(new AppError('FORBIDDEN', 'Missing permission to view parties'));
    }
    req.allowedPartyTypes = allowed;
    return next();
  } catch (err) {
    return next(err);
  }
}

async function guardCreateParty(req, _res, next) {
  try {
    const perms = await ensurePermissionsLoaded(req);
    const key = requiredKeyForType(req.body.type, 'create');
    if (!perms.has(key)) {
      return next(new AppError('FORBIDDEN', `Missing required permission: ${key}`));
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function guardPartyById(action, { transporterOnly = false } = {}) {
  return async (req, _res, next) => {
    try {
      const perms = await ensurePermissionsLoaded(req);
      const party = await prisma.party.findUnique({
        where: { id: req.params.id },
        select: { id: true, type: true },
      });
      if (!party) {
        return next(new AppError('NOT_FOUND', 'Party not found'));
      }
      if (transporterOnly && party.type !== 'TRANSPORTER') {
        return next(new AppError('VALIDATION_ERROR', 'Vehicles are only supported on TRANSPORTER parties'));
      }
      const key = requiredKeyForType(party.type, action);
      if (!perms.has(key)) {
        return next(new AppError('FORBIDDEN', `Missing required permission: ${key}`));
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

router.use(authenticate);

router.get('/', validate({ query: listQuerySchema }), guardListParties, partyController.listParties);
router.post('/', idempotency, validate({ body: createPartySchema }), guardCreateParty, partyController.createParty);
router.post('/vendor', idempotency, validate({ body: createPartySchema }), guardCreateParty, partyController.createParty);
router.post('/customer', idempotency, validate({ body: createPartySchema }), guardCreateParty, partyController.createParty);
router.post('/transporter', idempotency, validate({ body: createPartySchema }), guardCreateParty, partyController.createParty);

router.get('/:id', validate({ params: idParamSchema }), guardPartyById('view'), partyController.getParty);
router.get('/:id/summary', validate({ params: idParamSchema }), guardPartyById('view'), partyController.getPartySummary);
router.patch('/:id', validate({ params: idParamSchema, body: updatePartySchema }), guardPartyById('edit'), partyController.updateParty);
router.post('/:id/activate', validate({ params: idParamSchema }), guardPartyById('edit'), partyController.activateParty);
router.post('/:id/deactivate', validate({ params: idParamSchema }), guardPartyById('edit'), partyController.deactivateParty);

// Bank accounts sub-resource
router.get('/:id/bank-accounts', validate({ params: idParamSchema }), guardPartyById('view'), partyController.listPartyBanks);
router.post('/:id/bank-accounts', validate({ params: idParamSchema, body: partyBankBodySchema }), guardPartyById('edit'), partyController.createPartyBank);
router.patch('/:id/bank-accounts/:bankId', validate({ params: bankIdParamSchema, body: updatePartyBankSchema }), guardPartyById('edit'), partyController.updatePartyBank);
router.post('/:id/bank-accounts/:bankId/make-primary', validate({ params: bankIdParamSchema }), guardPartyById('edit'), partyController.makePrimaryPartyBank);
router.post('/:id/bank-accounts/:bankId/activate', validate({ params: bankIdParamSchema }), guardPartyById('edit'), partyController.activatePartyBank);
router.post('/:id/bank-accounts/:bankId/deactivate', validate({ params: bankIdParamSchema }), guardPartyById('edit'), partyController.deactivatePartyBank);

// Transporter vehicles sub-resource
router.get('/:id/vehicles', validate({ params: idParamSchema }), guardPartyById('view', { transporterOnly: true }), partyController.listPartyVehicles);
router.post('/:id/vehicles', validate({ params: idParamSchema, body: partyVehicleSchema }), guardPartyById('edit', { transporterOnly: true }), partyController.createPartyVehicle);
router.patch('/:id/vehicles/:vehicleId', validate({ params: vehicleIdParamSchema, body: partyVehicleSchema.partial().extend({ version: z.coerce.number().int().positive().optional() }) }), guardPartyById('edit', { transporterOnly: true }), partyController.updatePartyVehicle);
router.post('/:id/vehicles/:vehicleId/activate', validate({ params: vehicleIdParamSchema }), guardPartyById('edit', { transporterOnly: true }), partyController.activatePartyVehicle);
router.post('/:id/vehicles/:vehicleId/deactivate', validate({ params: vehicleIdParamSchema }), guardPartyById('edit', { transporterOnly: true }), partyController.deactivatePartyVehicle);

// Purchase history alias on /parties/:id
router.get(
  '/:id/purchase-history',
  requirePermission('purchases.history.view'),
  validate({
    params: idParamSchema,
    query: z.object({
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().max(100).optional(),
      from: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      to: z.preprocess(emptyToUndefined, z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
      status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED']).optional()),
    }),
  }),
  guardPartyById('view'),
  purchaseController.getVendorPurchaseHistory
);

module.exports = router;
