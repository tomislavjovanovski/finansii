import { Router } from 'express';
import {
  createForeignIncomeSourceSchema,
  markForeignConversionSchema,
  monthSchema,
  setMonthAmountSchema,
  updateForeignIncomeSourceSchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { ForeignIncomeService } from './foreign-income.service';

export function foreignIncomeRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new ForeignIncomeService(ctx);
  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/sources', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });
  router.post('/sources', requireHousehold, async (req, res) => {
    res
      .status(201)
      .json(await service.create(caller(req), parse(createForeignIncomeSourceSchema, req.body)));
  });
  router.patch('/sources/:id', requireHousehold, async (req, res) => {
    const input = parse(updateForeignIncomeSourceSchema, req.body);
    res.json(await service.update(caller(req), parse(uuidSchema, req.params['id']), input));
  });
  router.delete('/sources/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });
  router.put('/sources/:id/months/:month', requireHousehold, async (req, res) => {
    const { amount } = parse(setMonthAmountSchema, req.body);
    res.json(
      await service.setMonth(
        caller(req),
        parse(uuidSchema, req.params['id']),
        parse(monthSchema, req.params['month']),
        amount,
      ),
    );
  });
  router.delete('/sources/:id/months/:month', requireHousehold, async (req, res) => {
    res.json(
      await service.clearMonth(
        caller(req),
        parse(uuidSchema, req.params['id']),
        parse(monthSchema, req.params['month']),
      ),
    );
  });
  router.post('/conversions', requireHousehold, async (req, res) => {
    res.json(
      await service.markConversion(caller(req), parse(markForeignConversionSchema, req.body)),
    );
  });
  router.delete('/conversions/:transactionId', requireHousehold, async (req, res) => {
    await service.clearConversion(caller(req), parse(uuidSchema, req.params['transactionId']));
    res.status(204).end();
  });

  return router;
}
