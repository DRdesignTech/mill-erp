const ERROR_STATUS_MAP = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  DUPLICATE_SUSPECTED: 409,
  POSTING_KEY_CONFLICT: 409,
  ALREADY_POSTED: 409,
  OPENING_BALANCE_LOCKED: 409,
  ALREADY_REVERSED: 409,
  VALIDATION_ERROR: 422,
  PERIOD_LOCKED: 422,
  NO_FINANCIAL_YEAR: 422,
  UNBALANCED_ENTRY: 422,
  ACCOUNT_NOT_POSTABLE: 422,
  PARTY_REQUIRED: 422,
  PARTY_NOT_ALLOWED: 422,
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
