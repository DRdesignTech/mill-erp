const authService = require('../services/auth.service');
const { sendSuccess } = require('../utils/responses');
const { REFRESH_COOKIE_NAME, getRefreshCookieOptions } = require('../configs/cookies');

async function login(req, res) {
  const result = await authService.login({
    identifier: req.body.identifier,
    password: req.body.password,
    ip: req.ip,
    userAgent: req.get('user-agent'),
    requestId: req.requestId,
  });

  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    accessToken: result.accessToken,
    user: result.user,
    roleCode: result.roleCode,
    permissions: result.permissions,
  });
}

async function refresh(req, res) {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const result = await authService.refresh({
    rawRefreshToken,
    ip: req.ip,
    userAgent: req.get('user-agent'),
    requestId: req.requestId,
  });

  res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    accessToken: result.accessToken,
    user: result.user,
    roleCode: result.roleCode,
    permissions: result.permissions,
  });
}

async function logout(req, res) {
  const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const result = await authService.logout({
    rawRefreshToken,
    actorUserId: req.user?.id || null,
    ip: req.ip,
    requestId: req.requestId,
  });

  const cookieOpts = getRefreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: cookieOpts.httpOnly,
    secure: cookieOpts.secure,
    sameSite: cookieOpts.sameSite,
    path: cookieOpts.path,
  });

  return sendSuccess(res, result);
}

async function forgotPassword(req, res) {
  const result = await authService.forgotPassword({
    email: req.body.email,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function verifyResetOtp(req, res) {
  const result = await authService.verifyResetOtp({
    email: req.body.email,
    otp: req.body.otp,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function resetPassword(req, res) {
  const result = await authService.resetPassword({
    token: req.body.token,
    email: req.body.email,
    otp: req.body.otp,
    newPassword: req.body.newPassword,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function changePassword(req, res) {
  const result = await authService.changePassword({
    userId: req.user.id,
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, result);
}

async function me(req, res) {
  const data = await authService.getMe(req.user.id);
  return sendSuccess(res, data);
}

async function updateMe(req, res) {
  const data = await authService.updateMe(req.user.id, req.body, {
    ip: req.ip,
    requestId: req.requestId,
  });
  return sendSuccess(res, data);
}

module.exports = {
  login,
  refresh,
  logout,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  changePassword,
  me,
  updateMe,
};
