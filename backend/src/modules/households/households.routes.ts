import { Router } from 'express';
import { createHouseholdSchema, updateHouseholdSchema } from '@finansii/shared';
import { authOf, householdOf, requireAuth, requireHousehold } from '../../middleware/session';
import { ForbiddenError } from '../../shared/errors';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { HouseholdService } from './households.service';
import { can } from './policy';

export function householdsRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new HouseholdService(ctx);

  router.post('/', requireAuth, async (req, res) => {
    const auth = authOf(req);
    const input = parse(createHouseholdSchema, req.body);
    res.status(201).json(await service.create(auth.user.id, auth.sessionId, input, req.ip));
  });

  router.get('/current', requireHousehold, (req, res) => {
    const { membership } = householdOf(req);
    if (!can(membership.role, 'household:read')) throw new ForbiddenError();
    res.json({
      memberId: membership.memberId,
      role: membership.role,
      household: membership.household,
    });
  });

  router.patch('/current', requireHousehold, async (req, res) => {
    const { auth, membership } = householdOf(req);
    const input = parse(updateHouseholdSchema, req.body);
    res.json(await service.rename(membership, auth.user.id, input, req.ip));
  });

  return router;
}
