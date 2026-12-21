const stockService = require('../services/inventory/stockService');
const stockDocumentService = require('../services/inventory/stockDocumentService');
const thresholdAlertService = require('../services/inventory/thresholdAlertService');
const inventoryJobWorker = require('../services/inventory/inventoryJobWorker');
const settingsService = require('../services/settings.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

function sendList(res, result, extraMeta = {}) {
  const totalPages = Math.max(1, Math.ceil((result.total || 0) / (result.pageSize || 25)));
  return sendSuccess(res, result.items, {
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages,
    ...extraMeta,
  });
}

async function listStock(req, res) {
  const result = await stockService.listStockOverview(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function listStockByWarehouse(req, res) {
  const result = await stockService.listStockByWarehouse(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getProductStockDetail(req, res) {
  const data = await stockService.getProductStockDetail(req.params.productId);
  return sendSuccess(res, data);
}

async function getStockLedger(req, res) {
  const result = await stockService.getStockLedger(req.validatedQuery || req.query);
  return sendList(res, result, { includeRunningBalance: Boolean(result.includeRunningBalance) });
}

async function getMovementSummary(req, res) {
  const data = await stockService.getMovementSummary(req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function verifyBalances(_req, res) {
  const data = await stockService.verifyBalances();
  return sendSuccess(res, data);
}

async function createDispatch(req, res) {
  const created = await stockDocumentService.createDispatch(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function createTransfer(req, res) {
  const created = await stockDocumentService.createTransfer(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function createOpeningStock(req, res) {
  const created = await stockDocumentService.createOpeningStock(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function createAdjustment(req, res) {
  const created = await stockDocumentService.createAdjustment(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, created);
}

async function submitAdjustment(req, res) {
  const updated = await stockDocumentService.submitAdjustment(req.params.id, req.body || {}, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function approveAdjustment(req, res) {
  const updated = await stockDocumentService.actOnAdjustment(
    req.params.id,
    { action: 'APPROVE', comment: req.body?.comment || null, expectedLevelNo: req.body?.expectedLevelNo },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function rejectAdjustment(req, res) {
  const updated = await stockDocumentService.actOnAdjustment(
    req.params.id,
    { action: 'REJECT', comment: req.body.comment, expectedLevelNo: req.body?.expectedLevelNo },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function returnAdjustment(req, res) {
  const updated = await stockDocumentService.actOnAdjustment(
    req.params.id,
    { action: 'RETURN', comment: req.body.comment, expectedLevelNo: req.body?.expectedLevelNo },
    { actorUserId: req.user.id, ip: req.ip, requestId: req.requestId }
  );
  return sendSuccess(res, updated);
}

async function listDocuments(req, res) {
  const result = await stockDocumentService.listStockDocuments(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function getDocumentById(req, res) {
  const doc = await stockDocumentService.getStockDocumentById(req.params.id);
  return sendSuccess(res, doc);
}

async function reverseDocument(req, res) {
  const reversed = await stockDocumentService.reverseStockDocument(req.params.id, req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, reversed);
}

async function listThresholds(req, res) {
  const result = await thresholdAlertService.listThresholds(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function upsertThreshold(req, res) {
  const saved = await thresholdAlertService.upsertThreshold(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, saved);
}

async function listAlerts(req, res) {
  const result = await thresholdAlertService.listAlerts(req.validatedQuery || req.query);
  return sendList(res, result);
}

async function runAlertsCheck(_req, res) {
  const data = await thresholdAlertService.runLowStockCheck();
  await inventoryJobWorker.ensureRecurringInventoryJobs().catch(() => {});
  return sendSuccess(res, data);
}

async function acknowledgeAlert(req, res) {
  const updated = await thresholdAlertService.acknowledgeAlert(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, updated);
}

async function getInventorySettings(_req, res) {
  const all = await settingsService.getSettings();
  return sendSuccess(res, {
    inventory: all.inventory,
    pickups: all.pickups,
    versions: {
      inventory: all.versions.inventory,
      pickups: all.versions.pickups,
    },
  });
}

async function updateInventorySettings(req, res) {
  const updated = await settingsService.updateSettings(req.body, {
    actorUserId: req.user.id,
    actorRoleCode: req.user.roleCode,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, {
    inventory: updated.inventory,
    pickups: updated.pickups,
    versions: {
      inventory: updated.versions.inventory,
      pickups: updated.versions.pickups,
    },
  });
}

module.exports = {
  listStock,
  listStockByWarehouse,
  getProductStockDetail,
  getStockLedger,
  getMovementSummary,
  verifyBalances,
  createDispatch,
  createTransfer,
  createOpeningStock,
  createAdjustment,
  submitAdjustment,
  approveAdjustment,
  rejectAdjustment,
  returnAdjustment,
  listDocuments,
  getDocumentById,
  reverseDocument,
  listThresholds,
  upsertThreshold,
  listAlerts,
  runAlertsCheck,
  acknowledgeAlert,
  getInventorySettings,
  updateInventorySettings,
};
