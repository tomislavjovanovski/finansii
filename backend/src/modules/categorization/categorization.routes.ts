import { Router } from 'express';
import { applyGroupSchema } from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { ReviewGroupsService } from './groups.service';

export function categorizationRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new ReviewGroupsService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/groups', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });
  router.post('/groups/apply', requireHousehold, async (req, res) => {
    res.json(await service.apply(caller(req), parse(applyGroupSchema, req.body)));
  });

  return router;
}
