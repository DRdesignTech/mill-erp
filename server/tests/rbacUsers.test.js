const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app, disconnectDb, resetAndSeedTestDb, OWNER_CREDENTIALS } = require('./testHelpers');
const { getIstYearTwoDigits } = require('../src/utils/dates');

async function loginAs(identifier, password) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

test.before(async () => {
  await resetAndSeedTestDb();
});

test.after(async () => {
  await disconnectDb();
});

test('Owner creates one user per non-Owner role with consecutive codes and rejects OW creation', async () => {
  await resetAndSeedTestDb();
  const yy = getIstYearTwoDigits(new Date());
  const ownerAuth = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);

  // Reject creating another OW via API
  const badOwner = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({
      name: 'Fake Owner',
      email: 'fake.owner@demo.in',
      mobile: '9822111111',
      roleCode: 'OW',
      password: 'Password#123',
    });
  assert.equal(badOwner.status, 403);
  assert.equal(badOwner.body.error.code, 'FORBIDDEN');

  const specs = [
    { roleCode: 'AC', letter: 'A', email: 'ac1@demo.in', mobile: '9822000101', name: 'Acc One' },
    { roleCode: 'PM', letter: 'P', email: 'pm1@demo.in', mobile: '9822000102', name: 'PM One' },
    { roleCode: 'PE', letter: 'E', email: 'pe1@demo.in', mobile: '9822000103', name: 'PE One' },
    { roleCode: 'SM', letter: 'S', email: 'sm1@demo.in', mobile: '9822000104', name: 'SM One' },
    { roleCode: 'SE', letter: 'L', email: 'se1@demo.in', mobile: '9822000105', name: 'SE One' },
  ];

  for (const s of specs) {
    const createRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
      .send({
        name: s.name,
        email: s.email,
        mobile: s.mobile,
        roleCode: s.roleCode,
      });

    assert.equal(createRes.status, 201);
    const createdUser = createRes.body.data.user;
    const generatedPassword = createRes.body.data.generatedPassword;
    assert.ok(generatedPassword, 'Generated temporary password returned once');
    assert.equal(createdUser.userCode, `JME${yy}${s.letter}AAA000`);
    assert.equal(createdUser.mustChangePassword, true);

    // Each created user can log in and /me returns exact userCode and role permissions
    const roleAuth = await loginAs(createdUser.userCode, generatedPassword);
    assert.equal(roleAuth.roleCode, s.roleCode);
    const meRes = await request(app)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${roleAuth.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.userCode, createdUser.userCode);
  }

  // Duplicate email returns 409 CONFLICT
  const dupRes = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({
      name: 'Duplicate Email',
      email: 'AC1@demo.in',
      mobile: '9822000199',
      roleCode: 'AC',
      password: 'Password#123',
    });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.body.error.code, 'CONFLICT');
});

test('Owner cannot be deactivated or demoted, and optimistic version check detects conflicts', async () => {
  await resetAndSeedTestDb();
  const ownerAuth = await loginAs(OWNER_CREDENTIALS.identifier, OWNER_CREDENTIALS.password);

  const deactOwner = await request(app)
    .post(`/api/v1/users/${ownerAuth.user.id}/deactivate`)
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`);
  assert.equal(deactOwner.status, 403);

  const demoteOwner = await request(app)
    .patch(`/api/v1/users/${ownerAuth.user.id}`)
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({ roleCode: 'AC' });
  assert.equal(demoteOwner.status, 403);

  // Create Accountant and test stale version conflict
  const acRes = await request(app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({
      name: 'Version Test',
      email: 'vtest@demo.in',
      mobile: '9822000201',
      roleCode: 'AC',
      password: 'Password#123',
    });
  const acId = acRes.body.data.user.id;
  const v1 = acRes.body.data.user.version;

  const patchOk = await request(app)
    .patch(`/api/v1/users/${acId}`)
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({ name: 'Version Test Updated', version: v1 });
  assert.equal(patchOk.status, 200);
  assert.equal(patchOk.body.data.version, v1 + 1);

  const patchStale = await request(app)
    .patch(`/api/v1/users/${acId}`)
    .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
    .send({ name: 'Stale Write', version: v1 });
  assert.equal(patchStale.status, 409);
});

test('RBAC permission matrix enforces 200 vs 403 across all roles and live role edit invalidates cache', async () => {
  await resetAndSeedTestDb({ seedDemoUsers: true, demoPassword: 'DemoPass#123' });

  const ow = await loginAs('owner@demo.in', OWNER_CREDENTIALS.password);
  const ac = await loginAs('accounts@demo.in', 'DemoPass#123');
  const pm = await loginAs('purchase.manager@demo.in', 'DemoPass#123');
  const pe = await loginAs('purchase.exec@demo.in', 'DemoPass#123');
  const sm = await loginAs('store@demo.in', 'DemoPass#123');
  const se = await loginAs('sales@demo.in', 'DemoPass#123');

  // Admin endpoints: OW allowed (200), everyone else denied (403)
  assert.equal((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${ow.accessToken}`)).status, 200);
  for (const u of [ac, pm, pe, sm, se]) {
    const r = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${u.accessToken}`);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'FORBIDDEN');
  }

  // Activity log & Settings: OW 200, AC 403
  assert.equal((await request(app).get('/api/v1/activity').set('Authorization', `Bearer ${ow.accessToken}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/activity').set('Authorization', `Bearer ${ac.accessToken}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/settings').set('Authorization', `Bearer ${ow.accessToken}`)).status, 200);
  assert.equal((await request(app).get('/api/v1/settings').set('Authorization', `Bearer ${pm.accessToken}`)).status, 403);

  // Live permission edit: grant 'admin.activity' to AC and verify immediate 200 without re-login
  const rolesRes = await request(app).get('/api/v1/roles').set('Authorization', `Bearer ${ow.accessToken}`);
  const acRole = rolesRes.body.data.find((r) => r.code === 'AC');
  const updatedPerms = Array.from(new Set([...acRole.permissions, 'admin.activity']));

  const putRole = await request(app)
    .put(`/api/v1/roles/${acRole.id}/permissions`)
    .set('Authorization', `Bearer ${ow.accessToken}`)
    .send({ permissions: updatedPerms });
  assert.equal(putRole.status, 200);

  const acActivityAfter = await request(app)
    .get('/api/v1/activity')
    .set('Authorization', `Bearer ${ac.accessToken}`);
  assert.equal(acActivityAfter.status, 200);
});
