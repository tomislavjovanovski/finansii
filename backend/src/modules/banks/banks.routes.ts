import { Router } from 'express';
import type { BankDto } from '@finansii/shared';
import { requireAuth } from '../../middleware/session';
import type { AppContext } from '../../types';

export function banksRouter({ prisma }: AppContext): Router {
  const router = Router();

  router.get('/', requireAuth, async (_req, res) => {
    const banks = await prisma.bank.findMany({ orderBy: { name: 'asc' } });
    const data: BankDto[] = banks.map((bank) => ({
      id: bank.id,
      code: bank.code,
      name: bank.name,
      country: bank.country,
    }));
    res.json({ data });
  });

  return router;
}
