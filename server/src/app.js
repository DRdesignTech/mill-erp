const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const swaggerUi = require('swagger-ui-express');

const env = require('./configs/env');
const { corsOptions } = require('./configs/cors');
const requestId = require('./middlewares/requestId');
const { apiLimiter } = require('./middlewares/rateLimit');
const notFound = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');
const v1Routes = require('./routes/v1.routes');
const openApiSpec = require('./docs/openapi');

const app = express();

app.disable('x-powered-by');
// Respect the first reverse proxy hop (Render / Nginx / Cloudflare) so req.ip & rate limits use client IP
app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false);

app.use(requestId);
app.use(helmet());
app.use(cors(corsOptions));
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

if (env.NODE_ENV !== 'test') {
  morgan.token('requestId', (req) => req.requestId || '-');
  app.use(morgan('[:requestId] --> :method :url', { immediate: true }));
  app.use(morgan('[:requestId] :method :url :status :res[content-length] - :response-time ms'));
}

// OpenAPI docs are disabled in production to avoid exposing the full API schema publicly
if (env.NODE_ENV !== 'production') {
  const docsCsp = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
  });
  app.get('/docs.json', (_req, res) => res.json(openApiSpec));
  app.use('/docs', docsCsp, swaggerUi.serve, swaggerUi.setup(openApiSpec, { explorer: true }));
}

// API routes with global burst rate limiting
app.use('/api/v1', apiLimiter, v1Routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
