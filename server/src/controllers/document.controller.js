const documentCentreService = require('../services/documents/documentCentreService');
const { sendSuccess } = require('../utils/responses');

async function list(req, res) {
  const { items, meta } = await documentCentreService.listDocuments(
    req.user,
    req.userPermissions,
    req.validatedQuery || req.query
  );
  return sendSuccess(res, items, meta);
}

async function getById(req, res) {
  const doc = await documentCentreService.getDocumentById(req.user, req.userPermissions, req.params.id);
  return sendSuccess(res, documentCentreService.stripStorageKey(doc));
}

async function preview(req, res) {
  const data = await documentCentreService.getDocumentAccessUrl(req.user, req.userPermissions, req.params.id, {
    mode: 'preview',
    ip: req.ip,
    requestId: req.requestId,
  });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  return sendSuccess(res, data);
}

async function download(req, res) {
  const data = await documentCentreService.getDocumentAccessUrl(req.user, req.userPermissions, req.params.id, {
    mode: 'download',
    ip: req.ip,
    requestId: req.requestId,
  });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  return sendSuccess(res, data);
}

async function byEntity(req, res) {
  const items = await documentCentreService.getByEntity(
    req.user,
    req.userPermissions,
    req.params.type,
    req.params.id
  );
  return sendSuccess(res, items);
}

async function byParty(req, res) {
  const items = await documentCentreService.getByParty(req.user, req.userPermissions, req.params.id);
  return sendSuccess(res, items);
}

async function summary(req, res) {
  const data = await documentCentreService.getSummary(req.user, req.userPermissions);
  return sendSuccess(res, data);
}

module.exports = {
  list,
  getById,
  preview,
  download,
  byEntity,
  byParty,
  summary,
};
