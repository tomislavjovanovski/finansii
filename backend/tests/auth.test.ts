import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  PASSWORD,
  TestClient,
  createTestApp,
  resetDatabase,
  signUp,
  uniqueEmail,
  type TestApp,
} from './helpers/testApp';

let t: TestApp;
beforeAll(() => {
  t = createTestApp();
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.prisma));

describe('platform', () => {
  it('reports liveness and readiness without authentication', async () => {
    expect((await request(t.app).get(`${API}/health`)).body).toEqual({ status: 'ok' });
    expect((await request(t.app).get(`${API}/ready`)).body).toEqual({ status: 'ready' });
  });

  it('returns RFC 7807 problems for unknown routes and malformed JSON', async () => {
    const missing = await request(t.app).get(`${API}/nope`);
    expect(missing.status).toBe(404);
    expect(missing.headers['content-type']).toContain('application/problem+json');
    expect(missing.body).toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const bad = await request(t.app)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('MALFORMED_JSON');
  });

  it('sets security headers and disables caching', async () => {
    const res = await request(t.app).get(`${API}/health`);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});

describe('registration', () => {
  it('creates a user, starts a session and never returns secrets', async () => {
    const client = new TestClient(t.app);
    const res = await client.register('Ana@Example.test', 'Ana');
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'ana@example.test', displayName: 'Ana' });
    expect(res.body.csrfToken).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);

    const cookie = (res.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(cookie).toContain('finansii_sid=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');

    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.test' } });
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user.passwordHash).not.toContain(PASSWORD);
  });

  it('stores only a hash of the session token', async () => {
    const client = new TestClient(t.app);
    const res = await client.register();
    const token = /finansii_sid=([^;]+)/.exec(
      (res.headers['set-cookie'] as unknown as string[])[0] ?? '',
    )?.[1];
    const sessions = await t.prisma.session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).not.toBe(token);
    expect(sessions[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects duplicate emails (case-insensitive)', async () => {
    await signUp(t.app, { email: 'dup@example.test' });
    const res = await new TestClient(t.app).register('DUP@example.test');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_IN_USE');
  });

  it.each([
    ['too short', 'short'],
    ['too common', 'password12345'],
  ])('rejects a password that is %s', async (_label, password) => {
    const res = await request(t.app)
      .post(`${API}/auth/register`)
      .send({ email: uniqueEmail(), password, displayName: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].path).toBe('password');
  });

  it('rejects unknown fields (no mass assignment)', async () => {
    const res = await request(t.app).post(`${API}/auth/register`).send({
      email: uniqueEmail(),
      password: PASSWORD,
      displayName: 'X',
      isActive: false,
      role: 'OWNER',
    });
    expect(res.status).toBe(400);
  });
});

describe('invite-only registration mode', () => {
  let inviteApp: TestApp;
  beforeAll(() => {
    inviteApp = createTestApp({ REGISTRATION_MODE: 'invite' });
  });
  afterAll(() => inviteApp.close());

  it('allows the first user, then closes registration', async () => {
    expect((await new TestClient(inviteApp.app).register()).status).toBe(201);
    const second = await new TestClient(inviteApp.app).register();
    expect(second.status).toBe(403);
    expect(second.body.code).toBe('REGISTRATION_CLOSED');
  });

  it('allows registration with a valid invitation, bound to the invited email', async () => {
    const owner = await signUp(inviteApp.app, { household: 'Home' });
    const invited = await owner.client.post('/members/invitations', {
      email: 'guest@example.test',
      role: 'MEMBER',
    });
    expect(invited.status).toBe(201);
    const inviteToken = invited.body.inviteToken as string;

    const wrongEmail = await new TestClient(inviteApp.app).register('other@example.test', 'Other', {
      inviteToken,
    });
    expect(wrongEmail.status).toBe(400);
    expect(wrongEmail.body.code).toBe('INVALID_INVITATION');

    const guest = new TestClient(inviteApp.app);
    const ok = await guest.register('guest@example.test', 'Guest', { inviteToken });
    expect(ok.status).toBe(201);
    expect(ok.body.activeHouseholdId).toBe(owner.householdId);
    expect(ok.body.memberships[0].role).toBe('MEMBER');

    // single use
    const reuse = await new TestClient(inviteApp.app).register('guest@example.test', 'Guest', {
      inviteToken,
    });
    expect(reuse.status).toBe(400);
  });
});

describe('login, session and logout', () => {
  it('logs in with valid credentials and rejects invalid ones with one generic message', async () => {
    const { email } = await signUp(t.app);
    const ok = await new TestClient(t.app).login(email);
    expect(ok.status).toBe(200);

    const wrongPassword = await new TestClient(t.app).login(email, 'wrong-password-123');
    const unknownUser = await new TestClient(t.app).login('nobody@example.test');
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body.detail).toBe(unknownUser.body.detail);
  });

  it('serves /auth/me only with a valid session', async () => {
    expect((await request(t.app).get(`${API}/auth/me`)).status).toBe(401);
    const { client, email } = await signUp(t.app);
    const me = await client.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it('invalidates the session on logout', async () => {
    const { client } = await signUp(t.app);
    expect((await client.post('/auth/logout')).status).toBe(204);
    expect((await client.get('/auth/me')).status).toBe(401);
    const stored = await t.prisma.session.findFirstOrThrow();
    expect(stored.revokedAt).not.toBeNull();
  });

  it('rejects sessions that exceeded the idle timeout', async () => {
    const { client } = await signUp(t.app);
    await t.prisma.session.updateMany({
      data: { lastSeenAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) },
    });
    expect((await client.get('/auth/me')).status).toBe(401);
  });

  it('rejects sessions past their absolute expiry', async () => {
    const { client } = await signUp(t.app);
    await t.prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await client.get('/auth/me')).status).toBe(401);
  });

  it('rejects a forged session cookie', async () => {
    const res = await request(t.app)
      .get(`${API}/auth/me`)
      .set('Cookie', 'finansii_sid=forged-token-value');
    expect(res.status).toBe(401);
  });

  it('lists and revokes own sessions only', async () => {
    const a = await signUp(t.app);
    const b = await signUp(t.app);
    const second = new TestClient(t.app);
    await second.login(a.email);

    const list = await a.client.get('/auth/sessions');
    expect(list.body.data).toHaveLength(2);
    const other = (list.body.data as { id: string; current: boolean }[]).find((s) => !s.current);
    expect(other).toBeDefined();

    // B cannot see or revoke A's sessions
    expect((await b.client.delete(`/auth/sessions/${other?.id}`)).status).toBe(404);
    expect((await a.client.delete(`/auth/sessions/${other?.id}`)).status).toBe(204);
    expect((await second.get('/auth/me')).status).toBe(401);
  });

  it('changes password, signs out other sessions and requires the current password', async () => {
    const { client, email } = await signUp(t.app);
    const other = new TestClient(t.app);
    await other.login(email);

    const wrong = await client.post('/auth/password', {
      currentPassword: 'not-the-password',
      newPassword: 'a-brand-new-passphrase',
    });
    expect(wrong.status).toBe(400);

    const ok = await client.post('/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'a-brand-new-passphrase',
    });
    expect(ok.status).toBe(204);
    expect((await client.get('/auth/me')).status).toBe(200);
    expect((await other.get('/auth/me')).status).toBe(401);
    expect((await new TestClient(t.app).login(email, PASSWORD)).status).toBe(401);
    expect((await new TestClient(t.app).login(email, 'a-brand-new-passphrase')).status).toBe(200);
  });
});

describe('CSRF protection', () => {
  it('rejects authenticated state-changing requests without the token', async () => {
    const { client } = await signUp(t.app);
    const res = await client.agent.post(`${API}/households`).send({ name: 'Home' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_TOKEN');
  });

  it('rejects a wrong token and a disallowed origin', async () => {
    const { client } = await signUp(t.app);
    const wrong = await client.agent
      .post(`${API}/households`)
      .set('X-CSRF-Token', 'x'.repeat(64))
      .send({ name: 'Home' });
    expect(wrong.status).toBe(403);

    const origin = await client.agent
      .post(`${API}/households`)
      .set('X-CSRF-Token', client.csrf)
      .set('Origin', 'https://evil.example')
      .send({ name: 'Home' });
    expect(origin.status).toBe(403);
    expect(origin.body.code).toBe('CSRF_ORIGIN');
  });

  it('accepts an allowed origin with a valid token, and rejects a cross-origin login', async () => {
    const { client } = await signUp(t.app);
    const ok = await client.agent
      .post(`${API}/households`)
      .set('X-CSRF-Token', client.csrf)
      .set('Origin', 'http://localhost:5173')
      .send({ name: 'Home' });
    expect(ok.status).toBe(201);

    const login = await request(t.app)
      .post(`${API}/auth/login`)
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@example.test', password: PASSWORD });
    expect(login.status).toBe(403);
  });

  it('does not accept a CSRF token from another session', async () => {
    const a = await signUp(t.app);
    const b = await signUp(t.app);
    const res = await a.client.agent
      .post(`${API}/households`)
      .set('X-CSRF-Token', b.client.csrf)
      .send({ name: 'Home' });
    expect(res.status).toBe(403);
  });
});

describe('rate limiting', () => {
  it('throttles repeated failed logins for one account', async () => {
    const limited = createTestApp({ RATE_LIMIT_LOGIN_FAILURES_MAX: '3' });
    try {
      const attempts: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const res = await request(limited.app)
          .post(`${API}/auth/login`)
          .send({ email: 'victim@example.test', password: 'wrong-password-1' });
        attempts.push(res.status);
      }
      expect(attempts).toEqual([401, 401, 401, 429, 429]);
    } finally {
      await limited.close();
    }
  });

  it('throttles per-IP registration/login volume', async () => {
    const limited = createTestApp({ RATE_LIMIT_AUTH_MAX: '2' });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const res = await request(limited.app)
          .post(`${API}/auth/login`)
          .send({ email: `u${i}@example.test`, password: 'wrong-password-1' });
        statuses.push(res.status);
      }
      expect(statuses).toEqual([401, 401, 429]);
    } finally {
      await limited.close();
    }
  });
});

describe('audit trail', () => {
  it('records auth events without sensitive content, and is append-only', async () => {
    const { client, email } = await signUp(t.app);
    await client.post('/auth/logout');
    await new TestClient(t.app).login(email, 'wrong-password-1');

    const logs = await t.prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual([
      'auth.register',
      'auth.logout',
      'auth.login_failed',
    ]);
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain(PASSWORD);
    expect(serialized).not.toContain(email);

    await expect(t.prisma.auditLog.deleteMany()).rejects.toThrow();
    await expect(t.prisma.auditLog.updateMany({ data: { action: 'x' } })).rejects.toThrow();
  });
});
