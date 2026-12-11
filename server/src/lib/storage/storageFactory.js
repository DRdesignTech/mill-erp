const env = require('../../configs/env');
const localStorage = require('./localStorage');
const s3Storage = require('./s3Storage');

function getStorageDriver() {
  if (env.STORAGE_DRIVER === 's3') return s3Storage;
  return localStorage;
}

module.exports = { getStorageDriver };
