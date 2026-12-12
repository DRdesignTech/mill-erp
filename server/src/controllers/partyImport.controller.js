const partyImportService = require('../services/partyImport.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function downloadTemplate(req, res) {
  const type = req.validatedQuery.type;
  const { fileName, buffer } = await partyImportService.generateTemplate(type);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.status(200).send(buffer);
}

async function uploadImport(req, res) {
  const batch = await partyImportService.uploadAndValidateImport({
    file: req.file,
    type: req.validatedImportType,
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, batch);
}

async function getBatch(req, res) {
  return sendSuccess(res, req.importBatch);
}

async function listRows(req, res) {
  const { items, meta } = await partyImportService.listImportRows(
    req.params.id,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, items, meta);
}

async function downloadErrorsCsv(req, res) {
  const { fileName, csv } = await partyImportService.exportErrorsCsv(req.params.id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  return res.status(200).send(csv);
}

async function commitBatch(req, res) {
  const committed = await partyImportService.commitImportBatch(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, committed);
}

module.exports = {
  downloadTemplate,
  uploadImport,
  getBatch,
  listRows,
  downloadErrorsCsv,
  commitBatch,
};
