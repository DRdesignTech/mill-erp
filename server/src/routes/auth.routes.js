const express = require('express');
const { z } = require('zod');
const authController = require('../controllers/auth.controller');
const validate = require('../middlewares/validate');
const authenticate = require('../middlewares/authenticate');
const { loginLimiter, passwordResetLimiter, refreshLimiter } = require('../middlewares/rateLimit');

const router = express.Router();

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Email or user code is required'),
  password: z.string().min(1, 'Password is required'),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const resetSchema = z.union([
  z.object({
    token: z.string().trim().min(10, 'Reset token is required'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters'),
  }),
  z.object({
    email: z.string().trim().email('Valid email is required'),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
    newPassword: z.string().min(8, 'Password must be at least 8 characters'),
  }),
]);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

router.post('/login', loginLimiter, validate({ body: loginSchema }), authController.login);
router.post('/refresh', refreshLimiter, authController.refresh);
router.post('/logout', authController.logout);
router.post('/forgot-password', passwordResetLimiter, validate({ body: forgotSchema }), authController.forgotPassword);
router.post('/verify-reset-otp', passwordResetLimiter, validate({ body: verifyOtpSchema }), authController.verifyResetOtp);
router.post('/reset-password', passwordResetLimiter, validate({ body: resetSchema }), authController.resetPassword);
router.post('/change-password', authenticate, validate({ body: changePasswordSchema }), authController.changePassword);

module.exports = router;
