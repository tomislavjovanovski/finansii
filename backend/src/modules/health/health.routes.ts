import { Router } from 'express';
import type { AppContext } from '../../types';

export function healthRouter({ prisma }: AppContext): Router {
  const router = Router();

  // Liveness: process is up. No dependencies touched.
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness: database reachable. Details are never exposed to clients.
  router.get('/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ready' });
    } catch {
      res.status(503).type('application/problem+json').json({
        type: 'urn:finansii:problem:NOT_READY',
        title: 'Service not ready',
        status: 503,
        code: 'NOT_READY',
      });
    }
  });

  return router;
}
