const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const env = require('../../configs/env');
const logger = require('../logger');
const { AppError } = require('../../utils/errors');

let configured = false;

function ensureConfigured() {
  if (!configured) {
    cloudinary.config({
      cloudinary_url: env.CLOUDINARY_URL,
      secure: true,
    });
    configured = true;
  }
}

function getResourceType(extOrMime) {
  const s = String(extOrMime || '').toLowerCase();
  if (s === 'jpg' || s === 'jpeg' || s === 'png' || s.startsWith('image/')) {
    return 'image';
  }
  return 'raw';
}

function save({ buffer, ext }) {
  ensureConfigured();
  const resourceType = getResourceType(ext);
  const folder = (env.CLOUDINARY_FOLDER || 'mill-erp').trim();

  const isRaw = resourceType === 'raw';

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: resourceType,
        public_id: isRaw ? `${crypto.randomUUID()}.${ext}` : undefined,
        use_filename: false,
        unique_filename: !isRaw,
      },
      (err, result) => {
        if (err || !result) {
          return reject(new AppError('INTERNAL', `Cloudinary upload failed: ${err?.message || 'unknown error'}`));
        }
        return resolve({
          storedKey: result.public_id,
          url: result.secure_url,
        });
      }
    );
    stream.end(buffer);
  });
}

function getExtFromAttachment(attachment) {
  const mime = String(attachment?.mimeType || '').toLowerCase();
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('spreadsheetml')) return 'xlsx';
  if (mime === 'application/vnd.ms-excel') return 'xls';
  if (mime === 'text/csv') return 'csv';
  const name = String(attachment?.originalName || attachment?.storedKey || '');
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : null;
}

function getSignedUrl(attachment) {
  ensureConfigured();
  const resourceType = getResourceType(attachment.mimeType);
  const expiresAt = Math.floor(Date.now() / 1000) + env.SIGNED_URL_TTL_SECONDS;
  const format = resourceType === 'raw' ? null : getExtFromAttachment(attachment);

  const url = cloudinary.utils.private_download_url(attachment.storedKey, format, {
    resource_type: resourceType,
    type: 'upload',
    expires_at: expiresAt,
  });

  return {
    url,
    expiresInSeconds: env.SIGNED_URL_TTL_SECONDS,
  };
}

function verifyDownloadToken() {
  throw new AppError('VALIDATION_ERROR', 'Direct Cloudinary URLs do not use local download tokens');
}

async function readBuffer(storedKey, mimeType = 'application/octet-stream') {
  const { url } = getSignedUrl({ storedKey, mimeType });
  const response = await fetch(url);
  if (!response.ok) {
    throw new AppError('NOT_FOUND', `Failed to read Cloudinary object (${response.status})`);
  }
  const arr = await response.arrayBuffer();
  return Buffer.from(arr);
}

async function remove(storedKey, mimeType) {
  ensureConfigured();
  const resourceType = getResourceType(mimeType);
  await cloudinary.uploader.destroy(storedKey, { resource_type: resourceType }).catch((err) => {
    logger.warn('Failed to destroy Cloudinary object during cleanup', {
      storedKey,
      resourceType,
      errorMessage: err?.message,
    });
  });
}

module.exports = {
  driverName: 'cloudinary',
  save,
  getSignedUrl,
  verifyDownloadToken,
  readBuffer,
  remove,
};
