import { execFileSync } from 'node:child_process';
import { createPrismaClient } from '../src/db';
import { seedBanks } from '../src/seed';

/**
 * Prepares the TEST database for Playwright runs: applies migrations, wipes tenant data and
 * re-seeds reference banks. Refuses to touch any database whose name does not end in `_test`.
 */
const url = process.env['TEST_DATABASE_URL'];
if (!url) throw new Error('TEST_DATABASE_URL is not set');
const databaseName = new URL(url).pathname.replace(/^\//, '');
if (!databaseName.endsWith('_test')) {
  throw new Error(`Refusing to reset database "${databaseName}": name must end with "_test".`);
}

execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
  env: { ...process.env, DATABASE_URL: url },
  stdio: 'inherit',
});

const prisma = createPrismaClient(url);
try {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "AuditLog", "ImportRow", "ImportBatch", "Transaction", "BankAccount", "HouseholdInvitation", "HouseholdMember", "Session", "Household", "User" RESTART IDENTITY CASCADE',
  );
  await seedBanks(prisma);
  console.log(`Reset test database "${databaseName}".`);
} finally {
  await prisma.$disconnect();
}
