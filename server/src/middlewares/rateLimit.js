const { rateLimit } = require('express-rate-limit');
const env = require('../configs/env');
const { sendError } = require('../utils/responses');

function buildLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true',
    handler: (req, res) => {
      sendError(res, {
        statusCode: 429,
        code: 'RATE_LIMITED',
        message,
        requestId: req.requestId || null,
      });
    },
  });
}

const loginLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many login attempts. Please try again later.',
});

const passwordResetLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset requests. Please try again later.',
});

const publicShareLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many public invoice requests. Please try again later.',
});

const refreshLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many session refresh attempts. Please try again later.',
});

const apiLimiter = buildLimiter({
  windowMs: 60 * 1000,
  max: 300,
  message: 'Too many requests. Please slow down and try again.',
});

module.exports = {
  loginLimiter,
  passwordResetLimiter,
  publicShareLimiter,
  refreshLimiter,
  apiLimiter,
};
