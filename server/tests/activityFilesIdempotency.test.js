const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const request = require('supertest');
const { app, prisma, disconnectDb, resetAndSeedTestDb, OWNER_CREDENTIALS, UPLOAD_TEST_DIR } = require('./testHelpers');

async function loginOwner() {
  const res = await request(app).post('/api/v1/auth/login').send(OWNER_CREDENTIALS);
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await fs.rm(UPLOAD_TEST_DIR, { recursive: true, force: true }).catch(() => {});
  await disconnectDb();
});

test('activity_log records writes and database trigger rejects UPDATE and DELETE', async () => {
  await resetAndSeedTestDb();
  const token = await loginOwner();

  const settingsRes = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${token}`)
    .send({
      operations: { bagWeightKg: 40 },
    });
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.body.data.operations.bagWeightKg, 40);

  const actRes = await request(app)
    .get('/api/v1/activity?entityType=app_setting')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(actRes.status, 200);
  assert.ok(actRes.body.data.length >= 1);

  const firstId = actRes.body.data[0].id;
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`UPDATE "activity_log" SET "action" = 'TAMPERED' WHERE "id" = '${firstId}'`),
    /append-only/i
  );
  await assert.rejects(
    () => prisma.$executeRawUnsafe(`DELETE FROM "activity_log" WHERE "id" = '${firstId}'`),
    /append-only/i
  );
});

test('file upload rejects spoofed magic bytes and oversized payloads, and supports signed URLs with expiry', async () => {
  await resetAndSeedTestDb();
  const token = await loginOwner();

  // Fake PNG containing plain ASCII text instead of PNG magic header
  const badRes = await request(app)
    .post('/api/v1/files')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.from('not-a-real-png'), 'fake.png');
  assert.equal(badRes.status, 422);
  assert.equal(badRes.body.error.code, 'VALIDATION_ERROR');

  // Oversized buffer > MAX_UPLOAD_MB (10 MB default -> send 11 MB)
  const hugeBuf = Buffer.alloc(11 * 1024 * 1024, 0x25);
  const bigRes = await request(app)
    .post('/api/v1/files')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', hugeBuf, 'huge.pdf');
  assert.equal(bigRes.status, 413);
  assert.equal(bigRes.body.error.code, 'PAYLOAD_TOO_LARGE');

  // Valid PNG magic header bytes
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const upRes = await request(app)
    .post('/api/v1/files')
    .set('Authorization', `Bearer ${token}`)
    .field('ownerType', 'receipt')
    .field('ownerId', 'RCT/26-27/0001')
    .field('kind', 'screenshot')
    .attach('file', pngBuf, 'proof.png');
  assert.equal(upRes.status, 201);
  const fileId = upRes.body.data.id;

  const urlRes = await request(app)
    .get(`/api/v1/files/${fileId}/url`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(urlRes.status, 200);
  const signedPath = urlRes.body.data.url;

  const dlRes = await request(app).get(signedPath);
  assert.equal(dlRes.status, 200);
  assert.equal(Buffer.compare(dlRes.body, pngBuf), 0);

  // Tampered or expired signed link fails with 401
  const badTokenRes = await request(app).get(`${signedPath}tamper`);
  assert.equal(badTokenRes.status, 401);

  const env = require('../src/configs/env');
  const { signPayload } = require('../src/utils/crypto');
  const expiredToken = signPayload(
    { attachmentId: fileId, storedKey: upRes.body.data.storedKey },
    env.SIGNED_URL_SECRET,
    -10
  );
  const expiredRes = await request(app).get(`/api/v1/files/download/${expiredToken}`);
  assert.equal(expiredRes.status, 401);
  assert.match(expiredRes.body.error.message, /expired/i);

  // Soft delete removes download access
  const delRes = await request(app)
    .delete(`/api/v1/files/${fileId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(delRes.status, 200);

  const metaAfterDel = await request(app)
    .get(`/api/v1/files/${fileId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(metaAfterDel.status, 404);
});

test('Idempotency-Key replays stored response for same payload and rejects differing payload with 409', async () => {
  await resetAndSeedTestDb();
  const token = await loginOwner();
  const idemKey = 'create-sm-idem-001';
  const payload = {
    name: 'Idempotent Store Manager',
    email: 'idem.sm@demo.in',
    mobile: '9822000333',
    roleCode: 'SM',
    password: 'Password#123',
  };

  const first = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', idemKey)
    .send(payload);
  assert.equal(first.status, 201);

  const replay = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', idemKey)
    .send(payload);
  assert.equal(replay.status, 201);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.equal(replay.body.data.user.id, first.body.data.user.id);
  assert.equal(replay.body.data.user.userCode, first.body.data.user.userCode);

  const mismatch = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', idemKey)
    .send({ ...payload, name: 'Different Name' });
  assert.equal(mismatch.status, 409);
});
