import { loadConfigForTools } from '../src/tooling';
import { createPrismaClient } from '../src/db';
import { seedBanks } from '../src/seed';

const prisma = createPrismaClient(loadConfigForTools().databaseUrl);

try {
  await seedBanks(prisma);
  console.log('Seeded reference banks.');
} finally {
  await prisma.$disconnect();
}
