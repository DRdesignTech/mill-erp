const fileService = require('../services/file.service');
const { sendSuccess, sendCreated } = require('../utils/responses');

async function uploadFile(req, res) {
  const attachment = await fileService.uploadFile({
    file: req.file,
    ownerType: req.body?.ownerType,
    ownerId: req.body?.ownerId,
    kind: req.body?.kind,
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendCreated(res, attachment);
}

async function getFileMetadata(req, res) {
  const attachment = await fileService.getAttachmentById(req.params.id);
  return sendSuccess(res, attachment);
}

async function getFileSignedUrl(req, res) {
  const result = await fileService.getSignedDownloadUrl(req.params.id);
  return sendSuccess(res, result);
}

async function downloadSignedFile(req, res) {
  const { attachment, buffer } = await fileService.downloadBySignedToken(req.params.token);
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${attachment.originalName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(buffer);
}

async function deleteFile(req, res) {
  const deleted = await fileService.softDeleteAttachment(req.params.id, {
    actorUserId: req.user.id,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, deleted);
}

module.exports = {
  uploadFile,
  getFileMetadata,
  getFileSignedUrl,
  downloadSignedFile,
  deleteFile,
};
