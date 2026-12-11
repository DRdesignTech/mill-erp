const { prisma } = require('../lib/prisma');
const { sha256Hex } = require('../utils/crypto');
const { AppError } = require('../utils/errors');

function canonicalHash(req) {
  const payload = {
    method: req.method,
    path: req.baseUrl + req.path,
    body: req.body ?? null,
  };
  return sha256Hex(JSON.stringify(payload));
}

function idempotency(req, res, next) {
  const key = req.headers['idempotency-key'];
  if (!key || typeof key !== 'string' || !key.trim()) {
    return next();
  }

  if (req.method !== 'POST') {
    return next();
  }

  const trimmedKey = key.trim().slice(0, 128);
  const userId = req.user?.id;
  if (!userId) {
    return next();
  }

  const requestHash = canonicalHash(req);

  return prisma.idempotencyKey
    .findUnique({
      where: {
        key_userId: { key: trimmedKey, userId },
      },
    })
    .then((existing) => {
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return next(
            new AppError(
              'CONFLICT',
              'Idempotency-Key already used with a different request payload'
            )
          );
        }
        res.setHeader('Idempotency-Replayed', 'true');
        return res.status(existing.responseStatus).json(existing.responseBody);
      }

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          prisma.idempotencyKey
            .create({
              data: {
                key: trimmedKey,
                userId,
                method: req.method,
                path: (req.baseUrl + req.path).slice(0, 255),
                requestHash,
                responseStatus: res.statusCode,
                responseBody: body,
              },
            })
            .catch(() => {
              // Ignore race if identical key inserted concurrently
            })
            .finally(() => {
              originalJson(body);
            });
          return res;
        }
        return originalJson(body);
      };

      return next();
    })
    .catch(next);
}

module.exports = idempotency;
