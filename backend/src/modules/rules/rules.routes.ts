import { Router } from 'express';
import {
  applyRulesSchema,
  createRuleSchema,
  previewRuleSchema,
  updateRuleSchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { RulesService } from './rules.service';

export function rulesRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new RulesService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/builtin', requireHousehold, (_req, res) => {
    res.json({ data: service.builtin() });
  });
  router.get('/', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });
  router.post('/', requireHousehold, async (req, res) => {
    res.status(201).json(await service.create(caller(req), parse(createRuleSchema, req.body)));
  });
  router.post('/preview', requireHousehold, async (req, res) => {
    res.json(await service.preview(caller(req), parse(previewRuleSchema, req.body)));
  });
  router.post('/apply', requireHousehold, async (req, res) => {
    res.json(await service.apply(caller(req), parse(applyRulesSchema, req.body ?? {})));
  });
  router.post('/:id/apply', requireHousehold, async (req, res) => {
    res.json(await service.applyRule(caller(req), parse(uuidSchema, req.params['id'])));
  });
  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateRuleSchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });
  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  return router;
}
