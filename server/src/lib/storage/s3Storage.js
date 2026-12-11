const crypto = require('crypto');
const { AppError } = require('../../utils/errors');

// S3 storage driver interface stub (M0). Requires AWS SDK & credentials when STORAGE_DRIVER=s3.
async function save({ ext }) {
  const storedKey = `s3-stub/${crypto.randomUUID()}.${ext}`;
  return { storedKey };
}

function getSignedUrl(_attachment) {
  throw new AppError('INTERNAL', 'S3 storage driver is stubbed: configure AWS SDK and credentials for STORAGE_DRIVER=s3');
}

function verifyDownloadToken() {
  throw new AppError('INTERNAL', 'S3 storage driver does not serve local signed URLs');
}

async function readBuffer() {
  throw new AppError('INTERNAL', 'S3 storage driver readBuffer is stubbed');
}

async function remove() {
  return undefined;
}

module.exports = {
  driverName: 's3',
  save,
  getSignedUrl,
  verifyDownloadToken,
  readBuffer,
  remove,
};
