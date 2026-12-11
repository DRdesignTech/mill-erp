const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app, prisma, disconnectDb, resetAndSeedTestDb, OWNER_CREDENTIALS } = require('./testHelpers');
const { sha256Hex } = require('../src/utils/crypto');

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await disconnectDb();
});

test('health liveness and database readiness return 200', async () => {
  const live = await request(app).get('/api/v1/health');
  assert.equal(live.status, 200);
  assert.equal(live.body.data.status, 'ok');

  const ready = await request(app).get('/api/v1/health/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.body.data.status, 'ready');
});

test('login works with email (case-insensitive) and with userCode, and returns /me permissions', async () => {
  await resetAndSeedTestDb();
  const loginEmail = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: 'OWNER@DEMO.IN', password: OWNER_CREDENTIALS.password });

  assert.equal(loginEmail.status, 200);
  assert.ok(loginEmail.body.data.accessToken);
  const ownerCode = loginEmail.body.data.user.userCode;
  assert.match(ownerCode, /^JME\d{2}OAAA000$/);

  const loginCode = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: ownerCode, password: OWNER_CREDENTIALS.password });
  assert.equal(loginCode.status, 200);

  const meRes = await request(app)
    .get('/api/v1/me')
    .set('Authorization', `Bearer ${loginCode.body.data.accessToken}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.roleCode, 'OW');
  assert.equal(meRes.body.data.user.userCode, ownerCode);
  assert.ok(meRes.body.data.permissions.includes('admin.users'));
});

test('wrong password increments attempts and locks account after max attempts', async () => {
  await resetAndSeedTestDb();

  // LOCKOUT_MAX_ATTEMPTS is set to 3 in testHelpers
  const r1 = await request(app).post('/api/v1/auth/login').send({ identifier: OWNER_CREDENTIALS.identifier, password: 'wrong1' });
  assert.equal(r1.status, 401);

  const r2 = await request(app).post('/api/v1/auth/login').send({ identifier: OWNER_CREDENTIALS.identifier, password: 'wrong2' });
  assert.equal(r2.status, 401);

  const r3 = await request(app).post('/api/v1/auth/login').send({ identifier: OWNER_CREDENTIALS.identifier, password: 'wrong3' });
  assert.equal(r3.status, 429);
  assert.equal(r3.body.error.code, 'RATE_LIMITED');

  // Even the right password is rejected while locked
  const r4 = await request(app).post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  assert.equal(r4.status, 429);
});

test('refresh rotates cookie and reusing an old refresh token revokes the entire token family', async () => {
  await resetAndSeedTestDb();
  const agent = request.agent(app);

  const loginRes = await agent.post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  assert.equal(loginRes.status, 200);
  const firstCookies = loginRes.headers['set-cookie'];
  assert.ok(firstCookies && firstCookies.length > 0);
  assert.match(firstCookies[0], /HttpOnly/i);

  // Use first refresh token -> succeeds and rotates cookie
  const refresh1 = await agent.post('/api/v1/auth/refresh');
  assert.equal(refresh1.status, 200);
  assert.ok(refresh1.body.data.accessToken);
  const secondCookies = refresh1.headers['set-cookie'];

  // Replay the OLD first refresh cookie -> 401 and revokes entire family
  const replayOld = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', firstCookies);
  assert.equal(replayOld.status, 401);

  // Now even the NEW rotated cookie is revoked!
  const afterRevoke = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Cookie', secondCookies);
  assert.equal(afterRevoke.status, 401);
});

test('logout revokes refresh family and forgot/reset password completes', async () => {
  await resetAndSeedTestDb();
  const agent = request.agent(app);

  await agent.post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  const out = await agent.post('/api/v1/auth/logout');
  assert.equal(out.status, 200);

  const afterOut = await agent.post('/api/v1/auth/refresh');
  assert.equal(afterOut.status, 401);

  // Non-existent email returns same generic 200
  const unknownForgot = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@demo.in' });
  assert.equal(unknownForgot.status, 200);

  // Reset password flow using token stored hashed in DB
  const rawReset = 'test_reset_token_secret_1234567890';
  const owner = await prisma.user.findUnique({ where: { email: OWNER_CREDENTIALS.identifier } });
  await prisma.passwordResetToken.create({
    data: {
      userId: owner.id,
      tokenHash: sha256Hex(rawReset),
      expiresAt: new Date(Date.now() + 600_000),
    },
  });

  const resetRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: rawReset, newPassword: 'NewOwnerPass#999' });
  assert.equal(resetRes.status, 200);

  const newLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: OWNER_CREDENTIALS.identifier, password: 'NewOwnerPass#999' });
  assert.equal(newLogin.status, 200);
});

test('verify-reset-otp exchanges valid OTP for resetToken and rejects invalid or reused OTP', async () => {
  await resetAndSeedTestDb();
  const owner = await prisma.user.findUnique({ where: { email: OWNER_CREDENTIALS.identifier } });
  const testOtp = '654321';

  await prisma.passwordResetToken.create({
    data: {
      userId: owner.id,
      tokenHash: sha256Hex(`otp:${owner.id}:${testOtp}`),
      expiresAt: new Date(Date.now() + 600_000),
    },
  });

  const badVerify = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: owner.email, otp: '000000' });
  assert.equal(badVerify.status, 422);

  const okVerify = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: owner.email, otp: testOtp });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.body.data.verified, true);
  assert.ok(okVerify.body.data.resetToken);

  // Reusing the same OTP must fail
  const reuseVerify = await request(app)
    .post('/api/v1/auth/verify-reset-otp')
    .send({ email: owner.email, otp: testOtp });
  assert.equal(reuseVerify.status, 422);

  const resetRes = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token: okVerify.body.data.resetToken, newPassword: 'OtpVerifiedPass#123' });
  assert.equal(resetRes.status, 200);

  const loginAfter = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: owner.email, password: 'OtpVerifiedPass#123' });
  assert.equal(loginAfter.status, 200);
});

test('reset-password also accepts email + OTP directly and rejects bad OTP', async () => {
  await resetAndSeedTestDb();
  const owner = await prisma.user.findUnique({ where: { email: OWNER_CREDENTIALS.identifier } });
  const testOtp = '789012';

  await prisma.passwordResetToken.create({
    data: {
      userId: owner.id,
      tokenHash: sha256Hex(`otp:${owner.id}:${testOtp}`),
      expiresAt: new Date(Date.now() + 600_000),
    },
  });

  const badReset = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ email: owner.email, otp: '111111', newPassword: 'AnotherPass#123' });
  assert.equal(badReset.status, 422);

  const goodReset = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ email: owner.email, otp: testOtp, newPassword: 'DirectOtpPass#123' });
  assert.equal(goodReset.status, 200);

  const loginAfter = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier: owner.email, password: 'DirectOtpPass#123' });
  assert.equal(loginAfter.status, 200);
});
