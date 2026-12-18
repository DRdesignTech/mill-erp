const outstandingService = require('../services/finance/outstandingService');
const financeSettingsService = require('../services/finance/financeSettingsService');
const { runFinanceOverdueSweep } = require('../services/finance/overdueJobWorker');
const { sendSuccess } = require('../utils/responses');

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

async function getCustomerOutstanding(req, res) {
  const data = await outstandingService.getCustomerOutstanding(req.params.id, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getCustomerPaymentHistory(req, res) {
  const result = await outstandingService.getCustomerPaymentHistory(req.params.id, req.validatedQuery || req.query);
  return sendList(res, result, { customer: result.customer });
}

async function getCustomerOutstandingReport(req, res) {
  const perms = req.userPermissions;
  const canViewAll = Boolean(perms && (perms.has('sales.invoice.view.all') || perms.has('receipts.view.all') || perms.has('reports.finance')));
  const result = await outstandingService.getCustomerOutstandingReport(req.validatedQuery || req.query, {
    actorUserId: req.user.id,
    canViewAll,
  });
  return sendList(res, result, {
    asOfDate: result.asOfDate,
    summaryTotals: result.summaryTotals,
  });
}

async function listPaymentModeRules(_req, res) {
  const rules = await financeSettingsService.listPaymentModeRules();
  return sendSuccess(res, rules);
}

async function updatePaymentModeRules(req, res) {
  const rules = await financeSettingsService.updatePaymentModeRules(req.body, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, rules);
}

async function getCompanyProfile(_req, res) {
  const profile = await financeSettingsService.getCompanyProfile();
  return sendSuccess(res, profile);
}

async function updateCompanyProfile(req, res) {
  const profile = await financeSettingsService.updateCompanyProfile(req.body, {
    actorUserId: req.user.id,
    actorRoleCode: req.user.roleCode,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, profile);
}

async function getVendorOutstanding(req, res) {
  const data = await outstandingService.getVendorOutstanding(req.params.id, req.validatedQuery || req.query);
  return sendSuccess(res, data);
}

async function getVendorPaymentHistory(req, res) {
  const result = await outstandingService.getVendorPaymentHistory(req.params.id, req.validatedQuery || req.query);
  return sendList(res, result, { vendor: result.vendor });
}

async function getVendorOutstandingReport(req, res) {
  const result = await outstandingService.getVendorOutstandingReport(req.validatedQuery || req.query);
  return sendList(res, result, {
    asOfDate: result.asOfDate,
    summaryTotals: result.summaryTotals,
  });
}

async function runOverdueCheck(req, res) {
  const data = await runFinanceOverdueSweep({ asOfDate: req.body?.asOfDate || null });
  return sendSuccess(res, data);
}

module.exports = {
  getCustomerOutstanding,
  getCustomerPaymentHistory,
  getCustomerOutstandingReport,
  getVendorOutstanding,
  getVendorPaymentHistory,
  getVendorOutstandingReport,
  runOverdueCheck,
  listPaymentModeRules,
  updatePaymentModeRules,
  getCompanyProfile,
  updateCompanyProfile,
};
