const { AppError } = require('../utils/errors');
const reportRegistry = require('../services/reports/reportRegistry');
const exportService = require('../services/reports/exportService');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function listReports(req, res) {
  const items = await reportRegistry.listAvailableReports(req.user, req.userPermissions);
  return sendSuccess(res, items);
}

async function runReport(req, res) {
  const def = reportRegistry.getReportDefinition(req.params.key);
  if (req.user.roleCode !== 'OW' && def.requiredPermission && !req.userPermissions.has(def.requiredPermission)) {
    throw new AppError('FORBIDDEN', `Missing permission ${def.requiredPermission} for report "${def.key}"`);
  }
  const q = req.validatedQuery || req.query;
  const paging = { page: q.page, pageSize: q.pageSize };
  const result = await def.run(q, req.user, req.userPermissions, paging);
  return sendSuccess(res, {
    key: def.key,
    title: def.title,
    columns: def.columns,
    rows: result.rows,
    totals: result.totals || {},
    appliedFilters: result.appliedFilters || q,
  }, result.meta);
}

async function exportReport(req, res) {
  const body = req.body || {};
  const outcome = await exportService.requestExport({
    reportKey: req.params.key,
    format: body.format || 'xlsx',
    filters: body.filters || {},
    sync: Boolean(body.sync),
    user: req.user,
    perms: req.userPermissions,
    ip: req.ip,
    requestId: req.requestId,
  });

  if (outcome.sync) {
    res.setHeader('Content-Type', outcome.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${outcome.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(outcome.buffer);
  }

  return sendCreated(res, outcome.exportRecord);
}

async function getExportStatus(req, res) {
  const data = await exportService.getExportStatus(req.params.id, req.user);
  return sendSuccess(res, data);
}

async function downloadExport(req, res) {
  const { fileName, mimeType, buffer } = await exportService.downloadExport(req.params.id, req.user, {
    ip: req.ip,
    requestId: req.requestId,
  });
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(buffer);
}

module.exports = {
  listReports,
  runReport,
  exportReport,
  getExportStatus,
  downloadExport,
};
