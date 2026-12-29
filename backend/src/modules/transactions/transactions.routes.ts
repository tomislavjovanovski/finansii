import { Router } from 'express';
import {
  createTransactionSchema,
  listTransactionsQuerySchema,
  setCategorySchema,
  updateTransactionSchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { TransactionsService } from './transactions.service';

export function transactionsRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new TransactionsService(ctx);

  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    res.json(await service.list(caller(req), parse(listTransactionsQuerySchema, req.query)));
  });

  router.post('/', requireHousehold, async (req, res) => {
    res
      .status(201)
      .json(await service.create(caller(req), parse(createTransactionSchema, req.body)));
  });

  router.get('/:id', requireHousehold, async (req, res) => {
    res.json(await service.get(caller(req), parse(uuidSchema, req.params['id'])));
  });

  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateTransactionSchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });

  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  router.post('/:id/category', requireHousehold, async (req, res) => {
    const input = parse(setCategorySchema, req.body);
    res.json(await service.setCategory(caller(req), parse(uuidSchema, req.params['id']), input));
  });

  return router;
}
