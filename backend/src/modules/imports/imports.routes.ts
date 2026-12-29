import express, { Router } from 'express';
import {
  commitImportSchema,
  importMappingSchema,
  listImportRowsQuerySchema,
  listImportsQuerySchema,
  resolveImportRowSchema,
  uploadImportQuerySchema,
  uuidSchema,
} from '@finansii/shared';
import { householdOf, requireHousehold } from '../../middleware/session';
import type { RateLimiters } from '../../middleware/rateLimit';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { ImportsService } from './imports.service';

export function importsRouter(ctx: AppContext, limiters: RateLimiters): Router {
  const router = Router();
  const service = new ImportsService(ctx);

  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/formats', requireHousehold, (_req, res) => {
    res.json({ data: service.formats() });
  });

  router.get('/', requireHousehold, async (req, res) => {
    res.json(await service.list(caller(req), parse(listImportsQuerySchema, req.query)));
  });

  // The file is the raw request body (not multipart): no extra parser dependency, and the size limit is
  // enforced while the body streams in.
  router.post(
    '/',
    requireHousehold,
    limiters.upload,
    express.raw({ type: 'application/octet-stream', limit: ctx.config.imports.maxBytes }),
    async (req, res) => {
      const query = parse(uploadImportQuerySchema, req.query);
      res.status(201).json(await service.upload(caller(req), query, req.body));
    },
  );

  router.get('/:id', requireHousehold, async (req, res) => {
    res.json(await service.get(caller(req), parse(uuidSchema, req.params['id'])));
  });

  router.patch('/:id/mapping', requireHousehold, async (req, res) => {
    const mapping = parse(importMappingSchema, req.body);
    res.json(await service.setMapping(caller(req), parse(uuidSchema, req.params['id']), mapping));
  });

  router.get('/:id/rows', requireHousehold, async (req, res) => {
    const query = parse(listImportRowsQuerySchema, req.query);
    res.json(await service.rows(caller(req), parse(uuidSchema, req.params['id']), query));
  });

  router.patch('/:id/rows/:rowId', requireHousehold, async (req, res) => {
    const { resolution } = parse(resolveImportRowSchema, req.body);
    res.json(
      await service.resolveRow(
        caller(req),
        parse(uuidSchema, req.params['id']),
        parse(uuidSchema, req.params['rowId']),
        resolution,
      ),
    );
  });

  router.post('/:id/commit', requireHousehold, async (req, res) => {
    const input = parse(commitImportSchema, req.body ?? {});
    res.json(await service.commit(caller(req), parse(uuidSchema, req.params['id']), input));
  });

  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.cancel(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  return router;
}
