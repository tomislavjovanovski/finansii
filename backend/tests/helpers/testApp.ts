import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app';
import { loadConfig, type Config } from '../../src/config';
import { createPrismaClient, type PrismaClient } from '../../src/db';
import { createLogger } from '../../src/shared/logger';
import { testDatabaseUrl } from '../globalSetup';

export const API = '/api/v1';
export const PASSWORD = 'correct-horse-battery-staple';

export interface TestApp {
  app: Express;
  prisma: PrismaClient;
  config: Config;
  close(): Promise<void>;
}

export function createTestApp(env: Record<string, string> = {}): TestApp {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123456',
    REGISTRATION_MODE: 'open',
    COOKIE_SECURE: 'false',
    CORS_ORIGINS: 'http://localhost:5173',
    RATE_LIMIT_AUTH_MAX: '100000',
    RATE_LIMIT_LOGIN_FAILURES_MAX: '100000',
    RATE_LIMIT_GENERAL_MAX: '100000',
    RATE_LIMIT_UPLOAD_MAX: '100000',
    ...env,
  });
  const prisma = createPrismaClient(config.databaseUrl);
  const app = createApp({ config, prisma, logger: createLogger(config) });
  return { app, prisma, config, close: () => prisma.$disconnect() };
}

/** Wipes all tenant data (keeps reference banks and migration history). TRUNCATE bypasses the audit trigger. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "AuditLog", "ImportRow", "ImportBatch", "Transaction", "BankAccount", "HouseholdInvitation", "HouseholdMember", "Session", "Household", "User" RESTART IDENTITY CASCADE',
  );
}

let counter = 0;
export function uniqueEmail(prefix = 'user'): string {
  counter += 1;
  return `${prefix}${counter}@example.test`;
}

/** A browser-like client: keeps the session cookie and automatically sends the CSRF token. */
export class TestClient {
  readonly agent: ReturnType<typeof request.agent>;
  csrf = '';

  constructor(app: Express) {
    this.agent = request.agent(app);
  }

  async register(
    email: string = uniqueEmail(),
    displayName = 'Test User',
    extra: Record<string, unknown> = {},
  ) {
    const res = await this.agent
      .post(`${API}/auth/register`)
      .send({ email, password: PASSWORD, displayName, ...extra });
    if (res.status === 201) this.csrf = res.body.csrfToken as string;
    return Object.assign(res, { email });
  }

  async login(email: string, password: string = PASSWORD) {
    const res = await this.agent.post(`${API}/auth/login`).send({ email, password });
    if (res.status === 200) this.csrf = res.body.csrfToken as string;
    return res;
  }

  get(path: string) {
    return this.agent.get(`${API}${path}`);
  }
  post(path: string, body?: unknown) {
    return this.agent
      .post(`${API}${path}`)
      .set('X-CSRF-Token', this.csrf)
      .send(body as object);
  }
  put(path: string, body?: unknown) {
    return this.agent
      .put(`${API}${path}`)
      .set('X-CSRF-Token', this.csrf)
      .send(body as object);
  }
  patch(path: string, body?: unknown) {
    return this.agent
      .patch(`${API}${path}`)
      .set('X-CSRF-Token', this.csrf)
      .send(body as object);
  }
  delete(path: string) {
    return this.agent.delete(`${API}${path}`).set('X-CSRF-Token', this.csrf);
  }
  /** Uploads a file as the raw request body, the way the web app does. */
  upload(accountId: string, filename: string, body: Buffer, query: Record<string, string> = {}) {
    const params = new URLSearchParams({ accountId, filename, ...query });
    return this.agent
      .post(`${API}/imports?${params.toString()}`)
      .set('X-CSRF-Token', this.csrf)
      .set('Content-Type', 'application/octet-stream')
      .send(body);
  }
}

/** Registers a user, optionally creating a household, and returns the ready client. */
export async function signUp(
  app: Express,
  options: { household?: string; email?: string; name?: string } = {},
) {
  const client = new TestClient(app);
  const res = await client.register(options.email ?? uniqueEmail(), options.name ?? 'Test User');
  if (res.status !== 201)
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  let householdId: string | null = null;
  let memberId: string | null = null;
  if (options.household) {
    const created = await client.post('/households', { name: options.household });
    if (created.status !== 201) throw new Error(`household failed: ${created.status}`);
    householdId = created.body.household.id as string;
    memberId = created.body.memberId as string;
  }
  return { client, email: res.email, userId: res.body.user.id as string, householdId, memberId };
}

export async function firstBankId(prisma: PrismaClient): Promise<string> {
  const bank = await prisma.bank.findFirstOrThrow({ orderBy: { code: 'asc' } });
  return bank.id;
}
