import type { PrismaClient } from './db';

/** Reference banks. Idempotent: safe to run on every deploy. */
export const BANKS = [
  { code: 'NLB_MK', name: 'NLB Banka', country: 'MK' },
  { code: 'STOPANSKA', name: 'Stopanska Banka', country: 'MK' },
  { code: 'KOMERCIJALNA', name: 'Komercijalna Banka', country: 'MK' },
  { code: 'CASH', name: 'Cash', country: 'XX' },
  { code: 'OTHER', name: 'Other bank', country: 'XX' },
] as const;

export async function seedBanks(prisma: PrismaClient): Promise<void> {
  for (const bank of BANKS) {
    await prisma.bank.upsert({
      where: { code: bank.code },
      update: { name: bank.name, country: bank.country },
      create: bank,
    });
  }
}
