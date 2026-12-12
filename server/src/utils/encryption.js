const crypto = require('crypto');
const env = require('../configs/env');
const { AppError } = require('./errors');

const ALGORITHM = 'aes-256-gcm';

function getKeyBuffer() {
  return Buffer.from(env.DATA_ENCRYPTION_KEY, 'hex');
}

function encryptSecret(plaintext) {
  const value = String(plaintext || '').trim();
  if (!value) {
    throw new AppError('VALIDATION_ERROR', 'Bank account number cannot be empty');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(payload) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 3) {
    throw new AppError('INTERNAL', 'Encrypted bank data format is invalid');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getKeyBuffer(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function maskAccountNumber(last4) {
  return `XXXXXX${String(last4 || '').slice(-4).padStart(4, 'X')}`;
}

module.exports = {
  encryptSecret,
  decryptSecret,
  maskAccountNumber,
};
