const pickupService = require('../services/pickups/pickupService');
const { sendSuccess, sendCreated } = require('../utils/responses');

function sendList(res, result) {
  const totalPages = Math.max(1, Math.ceil((result.total || 0) / (result.pageSize || 25)));
  return sendSuccess(res, result.items, {
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages,
  });
}

async function createPickup(req, res) {
  const created = await pickupService.createPickup(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function listPickups(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const result = await pickupService.listPickups(req.validatedQuery || req.query, {
    canViewAll,
    userId: req.user.id,
  });
  return sendList(res, result);
}

async function getPickupById(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const pickup = await pickupService.getPickupById(req.params.id, {
    canViewAll,
    userId: req.user.id,
  });
  return sendSuccess(res, pickup);
}

async function updatePickup(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const updated = await pickupService.updatePickup(req.params.id, req.body, {
    actorUserId: req.user.id,
    canViewAll,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function markPickedUp(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const updated = await pickupService.transitionPickupStatus(
    req.params.id,
    {
      expectedFromStatus: 'PENDING',
      targetStatus: 'PICKED_UP',
      note: req.body?.note || null,
      vehicleNumber: req.body?.vehicleNumber,
      driverName: req.body?.driverName,
      driverMobile: req.body?.driverMobile,
    },
    { actorUserId: req.user.id, canViewAll, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function markInTransit(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const updated = await pickupService.transitionPickupStatus(
    req.params.id,
    {
      expectedFromStatus: 'PICKED_UP',
      targetStatus: 'IN_TRANSIT',
      note: req.body?.note || null,
      vehicleNumber: req.body?.vehicleNumber,
      driverName: req.body?.driverName,
      driverMobile: req.body?.driverMobile,
    },
    { actorUserId: req.user.id, canViewAll, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function changeStatus(req, res) {
  const targetStatus = req.body.status;
  const canViewAll = req.userPermissions.has('pickups.view.all');

  if (targetStatus === 'DELIVERED') {
    if (!req.userPermissions.has('pickups.receive')) {
      const { AppError } = require('../utils/errors');
      throw new AppError('FORBIDDEN', 'Missing required permission: pickups.receive');
    }
    const updated = await pickupService.deliverPickup(req.params.id, req.body, {
      actorUserId: req.user.id,
      ip: req.ip,
      requestId: req.requestId,
    });
    return sendSuccess(res, updated);
  }

  if (targetStatus === 'CANCELLED') {
    if (!req.userPermissions.has('pickups.cancel')) {
      const { AppError } = require('../utils/errors');
      throw new AppError('FORBIDDEN', 'Missing required permission: pickups.cancel');
    }
    const updated = await pickupService.cancelPickup(
      req.params.id,
      { reason: req.body.reason || req.body.note },
      { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
    );
    return sendSuccess(res, updated);
  }

  const expectedFromStatus = targetStatus === 'PICKED_UP' ? 'PENDING' : 'PICKED_UP';
  const updated = await pickupService.transitionPickupStatus(
    req.params.id,
    {
      expectedFromStatus,
      targetStatus,
      note: req.body.note || null,
      vehicleNumber: req.body.vehicleNumber,
      driverName: req.body.driverName,
      driverMobile: req.body.driverMobile,
    },
    { actorUserId: req.user.id, canViewAll, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function deliverPickup(req, res) {
  const updated = await pickupService.deliverPickup(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function cancelPickup(req, res) {
  const updated = await pickupService.cancelPickup(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function correctDeliveredReceipt(req, res) {
  const updated = await pickupService.correctDeliveredReceipt(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function uploadAttachment(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const data = await pickupService.uploadPickupAttachment(req.params.id, req.file, {
    kind: req.body?.kind || 'weighbridge_slip',
    actorUserId: req.user.id,
    canViewAll,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, data);
}

async function deleteAttachment(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const data = await pickupService.deletePickupAttachment(req.params.id, req.params.attId, {
    actorUserId: req.user.id,
    canViewAll,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

async function getSummary(req, res) {
  const canViewAll = req.userPermissions.has('pickups.view.all');
  const data = await pickupService.getPickupsSummary(req.validatedQuery || req.query, {
    canViewAll,
    userId: req.user.id,
  });
  return sendSuccess(res, data);
}

async function getHistoryByPerson(req, res) {
  const result = await pickupService.getPickupHistory('person', req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getHistoryByVehicle(req, res) {
  const result = await pickupService.getPickupHistory('vehicle', req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getHistoryByVendor(req, res) {
  const result = await pickupService.getPickupHistory('vendor', req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getHistoryByProduct(req, res) {
  const result = await pickupService.getPickupHistory('product', req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getPurchaseReceiptSummary(req, res) {
  const data = await pickupService.getPurchaseReceiptSummary(req.params.id);
  return sendSuccess(res, data);
}

module.exports = {
  createPickup,
  listPickups,
  getPickupById,
  updatePickup,
  markPickedUp,
  markInTransit,
  changeStatus,
  deliverPickup,
  cancelPickup,
  correctDeliveredReceipt,
  uploadAttachment,
  deleteAttachment,
  getSummary,
  getHistoryByPerson,
  getHistoryByVehicle,
  getHistoryByVendor,
  getHistoryByProduct,
  getPurchaseReceiptSummary,
};
