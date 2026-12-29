import { Router } from 'express';
import { linkTransferSchema, listTransfersQuerySchema, uuidSchema } from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { TransfersService } from './transfers.service';

export function transfersRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new TransfersService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    res.json(await service.list(caller(req), parse(listTransfersQuerySchema, req.query)));
  });
  router.post('/', requireHousehold, async (req, res) => {
    res.status(201).json(await service.link(caller(req), parse(linkTransferSchema, req.body)));
  });
  router.post('/detect', requireHousehold, async (req, res) => {
    res.json(await service.detect(caller(req)));
  });
  router.post('/:id/confirm', requireHousehold, async (req, res) => {
    res.json(await service.confirm(caller(req), parse(uuidSchema, req.params['id'])));
  });
  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.dismiss(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  return router;
}
