const env = require('./env');

const corsOptions = {
  origin(origin, callback) {
    // Allow non-browser requests (curl, healthchecks, supertest) and configured origins
    if (!origin || env.ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
  maxAge: 86400, // Cache CORS preflight OPTIONS responses (browsers cap at 2h-24h)
};

module.exports = { corsOptions };
