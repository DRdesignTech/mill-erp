const env = require('../configs/env');
const logger = require('./logger');

async function sendPasswordResetEmail({ to, name, resetLink }) {
  if (env.EMAIL_DRIVER === 'console' || env.NODE_ENV !== 'production') {
    logger.info('Password reset link generated (console email driver)', {
      to,
      name,
      resetLink: env.NODE_ENV === 'development' ? resetLink : '[REDACTED_IN_NON_DEV]',
    });
    return { delivered: true, driver: 'console' };
  }
  // Placeholder for future SMTP / SES integration
  throw new Error(`Email driver "${env.EMAIL_DRIVER}" is not configured yet`);
}

module.exports = { sendPasswordResetEmail };
