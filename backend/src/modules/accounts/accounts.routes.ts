import { Router } from 'express';
import {
  createAccountSchema,
  listAccountsQuerySchema,
  updateAccountSchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { AccountsService } from './accounts.service';

export function accountsRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new AccountsService(ctx);

  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    const { includeArchived } = parse(listAccountsQuerySchema, req.query);
    res.json({ data: await service.list(caller(req), includeArchived) });
  });

  router.post('/', requireHousehold, async (req, res) => {
    const input = parse(createAccountSchema, req.body);
    res.status(201).json(await service.create(caller(req), input));
  });

  router.get('/:id', requireHousehold, async (req, res) => {
    res.json(await service.get(caller(req), parse(uuidSchema, req.params['id'])));
  });

  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateAccountSchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });

  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  return router;
}
