const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const env = require('../../configs/env');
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

function getSignedUrl(attachment) {
  ensureConfigured();
  if (attachment.url) {
    return {
      url: attachment.url,
      expiresInSeconds: env.SIGNED_URL_TTL_SECONDS,
    };
  }
  const resourceType = getResourceType(attachment.mimeType);
  const url = cloudinary.url(attachment.storedKey, {
    resource_type: resourceType,
    secure: true,
  });
  return {
    url,
    expiresInSeconds: env.SIGNED_URL_TTL_SECONDS,
  };
}

function verifyDownloadToken() {
  throw new AppError('VALIDATION_ERROR', 'Direct Cloudinary URLs do not use local download tokens');
}

async function readBuffer() {
  throw new AppError('VALIDATION_ERROR', 'Use the Cloudinary URL returned by GET /files/:id/url');
}

async function remove(storedKey, mimeType) {
  ensureConfigured();
  const resourceType = getResourceType(mimeType);
  await cloudinary.uploader.destroy(storedKey, { resource_type: resourceType }).catch(() => {});
}

module.exports = {
  driverName: 'cloudinary',
  save,
  getSignedUrl,
  verifyDownloadToken,
  readBuffer,
  remove,
};
