import { createPrismaClient } from '../src/db';
import { hashPassword } from '../src/modules/auth/password';
import { seedBanks } from '../src/seed';
import { loadConfigForTools } from '../src/tooling';

/**
 * Synthetic demo household for local development ONLY. Everything created here is flagged
 * `isDemo` and the UI labels it as demo data. Never run against a real deployment.
 */
if (process.env['NODE_ENV'] === 'production') {
  throw new Error('Refusing to seed demo data when NODE_ENV=production.');
}

const prisma = createPrismaClient(loadConfigForTools().databaseUrl);
const DEMO_EMAIL = 'demo@finansii.local';

try {
  await seedBanks(prisma);

  if (await prisma.user.findUnique({ where: { email: DEMO_EMAIL } })) {
    console.log('Demo data already present.');
  } else {
    // Local-only synthetic credential, documented in the README.
    const user = await prisma.user.create({
      data: {
        email: DEMO_EMAIL,
        displayName: 'Demo User',
        passwordHash: await hashPassword('demo-password-1234'),
      },
    });
    const household = await prisma.household.create({
      data: { name: 'Demo Household (synthetic)', isDemo: true },
    });
    const member = await prisma.householdMember.create({
      data: { householdId: household.id, userId: user.id, role: 'OWNER' },
    });
    const bank = await prisma.bank.findUniqueOrThrow({ where: { code: 'OTHER' } });
    await prisma.bankAccount.createMany({
      data: [
        {
          householdId: household.id,
          ownerMemberId: member.id,
          bankId: bank.id,
          name: 'Demo checking account',
          type: 'CHECKING',
          currency: 'MKD',
          openingBalance: '10000.00',
          isDemo: true,
        },
        {
          householdId: household.id,
          ownerMemberId: member.id,
          bankId: bank.id,
          name: 'Demo savings account',
          type: 'SAVINGS',
          currency: 'EUR',
          openingBalance: '500.00',
          isDemo: true,
        },
      ],
    });
    console.log(`Created synthetic demo data. Login: ${DEMO_EMAIL} / demo-password-1234`);
  }
} finally {
  await prisma.$disconnect();
}
