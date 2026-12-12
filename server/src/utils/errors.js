const ERROR_STATUS_MAP = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  DUPLICATE_SUSPECTED: 409,
  VALIDATION_ERROR: 422,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

class AppError extends Error {
  constructor(code, message, fields = null, statusOverride = null, details = undefined) {
    super(message);
    this.code = ERROR_STATUS_MAP[code] ? code : 'INTERNAL';
    this.statusCode = statusOverride || ERROR_STATUS_MAP[this.code] || 500;
    this.fields = fields;
    this.details = details;
    this.isOperational = true;
  }
}

module.exports = {
  ERROR_STATUS_MAP,
  AppError,
};
