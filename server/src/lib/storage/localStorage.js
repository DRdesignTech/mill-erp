const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../../configs/env');
const { verifySignedPayload, signPayload } = require('../../utils/crypto');
const { AppError } = require('../../utils/errors');

function resolveUploadRoot() {
  return path.resolve(__dirname, '../../..', env.LOCAL_UPLOAD_DIR);
}

function buildSafePath(storedKey) {
  const root = resolveUploadRoot();
  const full = path.resolve(root, storedKey);
  if (!full.startsWith(root + path.sep) && full !== root) {
    throw new AppError('FORBIDDEN', 'Invalid storage key path');
  }
  return full;
}

async function save({ buffer, ext }) {
  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const storedKey = `${yyyy}/${mm}/${fileName}`;
  const fullPath = buildSafePath(storedKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return { storedKey };
}

function getSignedUrl(attachment) {
  const token = signPayload(
    { attachmentId: attachment.id, storedKey: attachment.storedKey },
    env.SIGNED_URL_SECRET,
    env.SIGNED_URL_TTL_SECONDS
  );
  return {
    url: `/api/v1/files/download/${token}`,
    expiresInSeconds: env.SIGNED_URL_TTL_SECONDS,
  };
}

function verifyDownloadToken(token) {
  const payload = verifySignedPayload(token, env.SIGNED_URL_SECRET);
  if (!payload) {
    throw new AppError('UNAUTHENTICATED', 'Invalid file download signature');
  }
  if (payload.expired) {
    throw new AppError('UNAUTHENTICATED', 'Signed download URL has expired');
  }
  return payload;
}

async function readBuffer(storedKey) {
  const fullPath = buildSafePath(storedKey);
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new AppError('NOT_FOUND', 'Stored file could not be found');
  }
}

async function remove(storedKey) {
  const fullPath = buildSafePath(storedKey);
  await fs.unlink(fullPath).catch(() => {});
}

module.exports = {
  driverName: 'local',
  save,
  getSignedUrl,
  verifyDownloadToken,
  readBuffer,
  remove,
};
