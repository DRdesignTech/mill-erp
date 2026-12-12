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
const notFound = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');
const v1Routes = require('./routes/v1.routes');
const openApiSpec = require('./docs/openapi');

const app = express();

app.disable('x-powered-by');
app.use(requestId);
app.use(cors(corsOptions));
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

if (env.NODE_ENV !== 'test') {
  morgan.token('requestId', (req) => req.requestId || '-');
  app.use(morgan('[:requestId] :method :url :status :res[content-length] - :response-time ms'));
}

// OpenAPI docs (CSP relaxed on /docs for Swagger UI assets)
app.get('/docs.json', (_req, res) => res.json(openApiSpec));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { explorer: true }));

// API routes with strict Helmet headers
app.use('/api/v1', helmet(), v1Routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
