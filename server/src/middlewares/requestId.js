const crypto = require('crypto');

const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;

function requestId(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const trimmed = typeof incoming === 'string' ? incoming.trim() : '';
  const id = SAFE_REQUEST_ID_RE.test(trimmed) ? trimmed : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

module.exports = requestId;
