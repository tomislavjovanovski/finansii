import { Router } from 'express';
import {
  addAliasSchema,
  createMerchantSchema,
  updateMerchantSchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { MerchantsService } from './merchants.service';

export function merchantsRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new MerchantsService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });
  router.get('/suggestions', requireHousehold, async (req, res) => {
    res.json({ data: await service.suggestions(caller(req)) });
  });
  router.post('/', requireHousehold, async (req, res) => {
    res.status(201).json(await service.create(caller(req), parse(createMerchantSchema, req.body)));
  });
  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateMerchantSchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });
  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });
  router.post('/:id/aliases', requireHousehold, async (req, res) => {
    const { alias } = parse(addAliasSchema, req.body);
    res
      .status(201)
      .json(await service.addAlias(caller(req), parse(uuidSchema, req.params['id']), alias));
  });
  router.delete('/:id/aliases/:aliasId', requireHousehold, async (req, res) => {
    res.json(
      await service.removeAlias(
        caller(req),
        parse(uuidSchema, req.params['id']),
        parse(uuidSchema, req.params['aliasId']),
      ),
    );
  });

  return router;
}
