const purchaseImportService = require('../services/imports/purchaseImportService');
const importMetaService = require('../services/imports/importMetaService');

function buildCtx(req) {
  return {
    actorUserId: req.user.id,
    actorRoleCode: req.user.roleCode,
    canViewAll: Boolean(req.userPermissions && req.userPermissions.has('imports.purchases.view.all')),
    ip: req.ip,
    requestId: req.requestId,
  };
}

function parseBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.toLowerCase() === 'true' || v === '1';
  return false;
}

async function getLimits(req, res) {
  const data = await purchaseImportService.getLimits();
  res.json({ data });
}

async function downloadSampleTemplate(req, res) {
  const templateId = typeof req.query.templateId === 'string' && req.query.templateId.trim()
    ? req.query.templateId.trim()
    : null;
  const { buffer, filename, mimeType } = await purchaseImportService.generateSampleTemplateXlsx({ templateId });
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
}

async function uploadBatch(req, res) {
  const uploadedFiles = Array.isArray(req.files)
    ? req.files.filter((f) => f.fieldname === 'files' || f.fieldname === 'file')
    : [];

  const body = req.body || {};
  const batch = await purchaseImportService.uploadBatch({
    files: uploadedFiles,
    vendorId: body.vendorId || null,
    templateId: body.templateId || null,
    defaultDate: body.defaultDate || null,
    groupingMode: body.groupingMode || null,
    note: body.note || null,
    confirmDuplicateFile: parseBool(body.confirmDuplicateFile),
    ...buildCtx(req),
  });

  res.status(202).json({ data: batch });
}

async function listBatches(req, res) {
  const result = await purchaseImportService.listBatches(req.query, buildCtx(req));
  res.json(result);
}

async function getBatchById(req, res) {
  const data = await purchaseImportService.getBatchById(req.params.id, buildCtx(req));
  res.json({ data });
}

async function getFileById(req, res) {
  const data = await purchaseImportService.getFileById(req.params.id, buildCtx(req));
  res.json({ data });
}

async function getFilePreview(req, res) {
  const data = await purchaseImportService.getFilePreview(req.params.id, buildCtx(req));
  res.json({ data });
}

async function applyMapping(req, res) {
  const data = await purchaseImportService.applyMapping(req.params.id, req.body, buildCtx(req));
  res.status(202).json({ data });
}

async function reprocessFile(req, res) {
  const data = await purchaseImportService.reprocessFile(req.params.id, req.body || {}, buildCtx(req));
  res.status(202).json({ data });
}

async function cancelFile(req, res) {
  const data = await purchaseImportService.cancelFile(req.params.id, buildCtx(req));
  res.json({ data });
}

async function deleteFile(req, res) {
  const data = await purchaseImportService.deleteCancelledFile(req.params.id, buildCtx(req));
  res.json({ data });
}

async function listGroups(req, res) {
  const result = await purchaseImportService.listGroups(
    { ...req.query, fileId: req.params.id },
    buildCtx(req)
  );
  res.json(result);
}

async function getGroupById(req, res) {
  const data = await purchaseImportService.getGroupById(req.params.groupId, buildCtx(req));
  res.json({ data });
}

async function editRow(req, res) {
  const data = await purchaseImportService.editRow(req.params.rowId, req.body, buildCtx(req));
  res.json({ data });
}

async function matchRowEntity(req, res) {
  const data = await purchaseImportService.matchRowEntity(req.params.rowId, req.body, buildCtx(req));
  res.json({ data });
}

async function skipGroup(req, res) {
  const data = await purchaseImportService.skipGroup(req.params.groupId, buildCtx(req));
  res.json({ data });
}

async function unskipGroup(req, res) {
  const data = await purchaseImportService.unskipGroup(req.params.groupId, buildCtx(req));
  res.json({ data });
}

async function rejectGroup(req, res) {
  const data = await purchaseImportService.rejectGroup(req.params.groupId, {
    reason: req.body.reason,
    ...buildCtx(req),
  });
  res.json({ data });
}

async function revalidateGroup(req, res) {
  const data = await purchaseImportService.revalidateGroup(req.params.groupId, buildCtx(req));
  res.json({ data });
}

async function approveGroup(req, res) {
  const data = await purchaseImportService.approveGroup(req.params.groupId, {
    ...(req.body || {}),
    ...buildCtx(req),
  });
  res.json({ data });
}

async function bulkApproveFile(req, res) {
  const data = await purchaseImportService.bulkApproveFile(req.params.id, {
    ...(req.body || {}),
    ...buildCtx(req),
  });
  res.json({ data });
}

async function downloadOriginalFile(req, res) {
  const data = await purchaseImportService.getOriginalDownloadUrl(req.params.id, buildCtx(req));
  res.json({ data });
}

async function downloadErrorReport(req, res) {
  const { buffer, filename, mimeType } = await purchaseImportService.generateErrorReportXlsx(req.params.id, buildCtx(req));
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
}

// Templates, aliases, synonyms
async function listTemplates(req, res) {
  const result = await importMetaService.listTemplates(req.query);
  res.json(result);
}

async function createTemplate(req, res) {
  const data = await importMetaService.createTemplate(req.body, buildCtx(req));
  res.status(201).json({ data });
}

async function updateTemplate(req, res) {
  const data = await importMetaService.updateTemplate(req.params.id, req.body, buildCtx(req));
  res.json({ data });
}

async function deleteTemplate(req, res) {
  const data = await importMetaService.deleteTemplate(req.params.id, buildCtx(req));
  res.json({ data });
}

async function listVendorAliases(req, res) {
  const result = await importMetaService.listVendorAliases(req.query);
  res.json(result);
}

async function createVendorAlias(req, res) {
  const data = await importMetaService.createVendorAlias(req.body, buildCtx(req));
  res.status(201).json({ data });
}

async function deleteVendorAlias(req, res) {
  const data = await importMetaService.deleteVendorAlias(req.params.id, buildCtx(req));
  res.json({ data });
}

async function listProductAliases(req, res) {
  const result = await importMetaService.listProductAliases(req.query);
  res.json(result);
}

async function createProductAlias(req, res) {
  const data = await importMetaService.createProductAlias(req.body, buildCtx(req));
  res.status(201).json({ data });
}

async function deleteProductAlias(req, res) {
  const data = await importMetaService.deleteProductAlias(req.params.id, buildCtx(req));
  res.json({ data });
}

async function listSynonyms(req, res) {
  const data = await importMetaService.listSynonyms(req.query);
  res.json({ data });
}

async function createSynonym(req, res) {
  const data = await importMetaService.createSynonym(req.body, buildCtx(req));
  res.status(201).json({ data });
}

async function deleteSynonym(req, res) {
  const data = await importMetaService.deleteSynonym(req.params.id, buildCtx(req));
  res.json({ data });
}

module.exports = {
  getLimits,
  downloadSampleTemplate,
  uploadBatch,
  listBatches,
  getBatchById,
  getFileById,
  getFilePreview,
  applyMapping,
  reprocessFile,
  cancelFile,
  deleteFile,
  listGroups,
  getGroupById,
  editRow,
  matchRowEntity,
  skipGroup,
  unskipGroup,
  rejectGroup,
  revalidateGroup,
  approveGroup,
  bulkApproveFile,
  downloadOriginalFile,
  downloadErrorReport,
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  listVendorAliases,
  createVendorAlias,
  deleteVendorAlias,
  listProductAliases,
  createProductAlias,
  deleteProductAlias,
  listSynonyms,
  createSynonym,
  deleteSynonym,
};
