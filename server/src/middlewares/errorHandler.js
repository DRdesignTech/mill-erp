const { sendError } = require('../utils/responses');
const { AppError } = require('../utils/errors');
const logger = require('../lib/logger');

function errorHandler(err, req, res, _next) {
  const requestId = req.requestId || null;

  if (err instanceof AppError) {
    return sendError(res, {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      fields: err.fields,
      details: err.details,
      requestId,
    });
  }

  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, {
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Uploaded file exceeds maximum allowed size',
        requestId,
      });
    }
    return sendError(res, {
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: err.message || 'File upload validation error',
      requestId,
    });
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, {
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Malformed JSON request body',
      requestId,
    });
  }

  if (err && err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'record';
    return sendError(res, {
      statusCode: 409,
      code: 'CONFLICT',
      message: `Duplicate value violates unique constraint (${target})`,
      requestId,
    });
  }

  if (err && err.code === 'P2025') {
    return sendError(res, {
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Requested record was not found',
      requestId,
    });
  }

  logger.error('Unhandled server error', {
    requestId,
    method: req.method,
    path: req.originalUrl,
    errorName: err?.name,
    errorMessage: err?.message,
    stack: err?.stack,
  });

  return sendError(res, {
    statusCode: 500,
    code: 'INTERNAL',
    message: 'An unexpected error occurred',
    requestId,
  });
}

module.exports = errorHandler;
