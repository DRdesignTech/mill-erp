function sendSuccess(res, data, meta = undefined, statusCode = 200) {
  const payload = { data };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

function sendCreated(res, data, meta = undefined) {
  return sendSuccess(res, data, meta, 201);
}

function sendError(res, { statusCode = 500, code = 'INTERNAL', message = 'Internal server error', fields, details, requestId }) {
  const errorObj = {
    code,
    message,
    requestId: requestId || null,
  };
  if (Array.isArray(fields) && fields.length > 0) {
    errorObj.fields = fields;
  }
  if (details !== undefined) {
    errorObj.details = details;
  }
  return res.status(statusCode).json({ error: errorObj });
}

module.exports = {
  sendSuccess,
  sendCreated,
  sendError,
};
