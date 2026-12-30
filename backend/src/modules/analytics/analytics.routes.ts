import { Router } from 'express';
import { analyticsQuerySchema } from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { AnalyticsService } from './analytics.service';

export function analyticsRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new AnalyticsService(ctx);

  router.get('/overview', requireHousehold, async (req, res) => {
    const { auth, membership } = householdOf(req);
    res.json(
      await service.overview(
        { userId: auth.user.id, membership, ip: req.ip },
        parse(analyticsQuerySchema, req.query),
      ),
    );
  });

  return router;
}
