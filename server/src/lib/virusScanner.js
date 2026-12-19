const env = require('../configs/env');
const logger = require('./logger');

let warnedInProd = false;

/**
 * Virus scanning hook before storing uploaded file buffers.
 * Replace with ClamAV / cloud AV integration in production.
 */
async function scanFileBuffer(_buffer, _meta) {
  if (env.NODE_ENV === 'production' && !warnedInProd) {
    warnedInProd = true;
    logger.warn('Malware scanner is running in stub-noop mode in production; configure ClamAV or cloud AV');
  }
  return { clean: true, engine: 'stub-noop' };
}

module.exports = { scanFileBuffer };
