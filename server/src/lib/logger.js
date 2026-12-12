const REDACT_EXACT = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'generatedpassword',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'resettoken',
  'tokenhash',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
  'otp',
  'apikey',
]);

function shouldRedactKey(key) {
  const lower = String(key || '').toLowerCase();
  if (REDACT_EXACT.has(lower)) return true;
  return (
    lower.includes('password') ||
    lower.includes('secret') ||
    lower.includes('token') ||
    lower.endsWith('otp')
  );
}

function redactObject(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && typeof value.toJSON === 'function') {
    return value.toJSON();
  }
  if (Array.isArray(value)) return value.map(redactObject);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = shouldRedactKey(k) ? '[REDACTED]' : redactObject(v);
    }
    return out;
  }
  return value;
}

function log(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...redactObject(meta),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

module.exports = {
  redactObject,
  info: (msg, meta) => log('info', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  error: (msg, meta) => log('error', msg, meta),
};
