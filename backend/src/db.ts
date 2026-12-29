import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export type { PrismaClient };
export { Prisma } from './generated/prisma/client';

export function createPrismaClient(databaseUrl: string): PrismaClient {
  // The connection string may carry `?schema=` for Prisma tooling; the pg driver ignores it.
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}
