import { execFileSync } from 'node:child_process';
import { createPrismaClient } from '../src/db';
import { seedBanks } from '../src/seed';

export function testDatabaseUrl(): string {
  try {
    process.loadEnvFile('../.env');
  } catch {
    // CI provides the variable directly.
  }
  const url = process.env['TEST_DATABASE_URL'];
  if (!url)
    throw new Error('TEST_DATABASE_URL is not set. Start the database with `npm run db:up`.');
  if (url === process.env['DATABASE_URL']) {
    throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL: tests wipe their database.');
  }
  return url;
}

/** Applies real migrations to the test database once per test run, then seeds reference banks. */
export default async function setup(): Promise<void> {
  const url = testDatabaseUrl();
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
  const prisma = createPrismaClient(url);
  try {
    await seedBanks(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
