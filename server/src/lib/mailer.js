const env = require('../configs/env');
const logger = require('./logger');

async function sendPasswordResetEmail({ to, name, otp, resetLink, expiresMinutes = 10 }) {
  if (env.EMAIL_DRIVER === 'console') {
    logger.info('Password reset verification generated (console email driver)', {
      to,
      name,
      expiresMinutes,
      otp: env.NODE_ENV === 'development' ? otp : '[REDACTED_IN_NON_DEV]',
      resetLink: env.NODE_ENV === 'development' ? resetLink : '[REDACTED_IN_NON_DEV]',
    });

    if (env.NODE_ENV === 'development') {
      console.log(
        [
          '',
          '============================================================',
          '[MILL ERP - CONSOLE EMAIL] Password Reset Verification',
          `To      : ${to} (${name})`,
          `OTP     : ${otp}  (valid for ${expiresMinutes} minutes)`,
          `Link    : ${resetLink}`,
          '============================================================',
          '',
        ].join('\n')
      );
    }

    return { delivered: true, driver: 'console' };
  }

  // Placeholder for future SMTP / SES integration
  throw new Error(`Email driver "${env.EMAIL_DRIVER}" is not configured yet`);
}

module.exports = { sendPasswordResetEmail };
