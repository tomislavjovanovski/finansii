import { Router } from 'express';
import {
  createCategorySchema,
  deleteCategoryQuerySchema,
  updateCategorySchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { CategoriesService } from './categories.service';

export function categoriesRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new CategoriesService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });
  router.post('/', requireHousehold, async (req, res) => {
    res.status(201).json(await service.create(caller(req), parse(createCategorySchema, req.body)));
  });
  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateCategorySchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });
  router.delete('/:id', requireHousehold, async (req, res) => {
    const { reassignTo } = parse(deleteCategoryQuerySchema, req.query);
    await service.remove(caller(req), parse(uuidSchema, req.params['id']), reassignTo);
    res.status(204).end();
  });

  return router;
}
