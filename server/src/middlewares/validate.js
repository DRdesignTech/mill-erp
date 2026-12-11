const { AppError } = require('../utils/errors');

function stripNulBytes(value) {
  if (typeof value === 'string') {
    return value.replace(/\u0000/g, '');
  }
  if (Array.isArray(value)) {
    return value.map(stripNulBytes);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = stripNulBytes(v);
    }
    return out;
  }
  return value;
}

function formatZodIssues(issues) {
  return (issues || []).map((issue) => ({
    field: issue.path && issue.path.length > 0 ? issue.path.join('.') : 'root',
    message: issue.message,
  }));
}

function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    try {
      if (params) {
        const res = params.safeParse(stripNulBytes(req.params));
        if (!res.success) {
          return next(new AppError('VALIDATION_ERROR', 'Invalid path parameters', formatZodIssues(res.error.issues)));
        }
        req.params = res.data;
      }

      if (query) {
        const res = query.safeParse(stripNulBytes(req.query));
        if (!res.success) {
          return next(new AppError('VALIDATION_ERROR', 'Invalid query parameters', formatZodIssues(res.error.issues)));
        }
        req.validatedQuery = res.data;
      }

      if (body) {
        const res = body.safeParse(stripNulBytes(req.body));
        if (!res.success) {
          return next(new AppError('VALIDATION_ERROR', 'Validation failed', formatZodIssues(res.error.issues)));
        }
        req.body = res.data;
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = validate;
