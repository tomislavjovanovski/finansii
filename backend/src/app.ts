import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { csrfProtection } from './middleware/csrf';
import { createRateLimiters } from './middleware/rateLimit';
import { sessionMiddleware } from './middleware/session';
import { accountsRouter } from './modules/accounts/accounts.routes';
import { analyticsRouter } from './modules/analytics/analytics.routes';
import { authRouter } from './modules/auth/auth.routes';
import { banksRouter } from './modules/banks/banks.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { categorizationRouter } from './modules/categorization/categorization.routes';
import { foreignIncomeRouter } from './modules/foreign-income/foreign-income.routes';
import { healthRouter } from './modules/health/health.routes';
import { householdsRouter } from './modules/households/households.routes';
import { importsRouter } from './modules/imports/imports.routes';
import { membersRouter } from './modules/members/members.routes';
import { merchantsRouter } from './modules/merchants/merchants.routes';
import { rulesRouter } from './modules/rules/rules.routes';
import { transactionsRouter } from './modules/transactions/transactions.routes';
import { transfersRouter } from './modules/transfers/transfers.routes';
import { createErrorHandler, notFoundHandler } from './shared/errorHandler';
import type { AppContext } from './types';

export function createApp(ctx: AppContext): Express {
  const { config, logger } = ctx;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Only method, path (no query string) and status are logged — never bodies or headers.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const limiters = createRateLimiters(config);
  const api = Router();

  api.use(healthRouter(ctx));
  api.use(limiters.general);
  api.use(express.json({ limit: '100kb' }));
  api.use(cookieParser());
  api.use(sessionMiddleware(ctx));
  api.use(csrfProtection(config));

  api.use('/auth', authRouter(ctx, limiters));
  api.use('/households', householdsRouter(ctx));
  api.use('/members', membersRouter(ctx));
  api.use('/banks', banksRouter(ctx));
  api.use('/accounts', accountsRouter(ctx));
  api.use('/transactions', transactionsRouter(ctx));
  api.use('/imports', importsRouter(ctx, limiters));
  api.use('/categories', categoriesRouter(ctx));
  api.use('/merchants', merchantsRouter(ctx));
  api.use('/rules', rulesRouter(ctx));
  api.use('/categorization', categorizationRouter(ctx));
  api.use('/transfers', transfersRouter(ctx));
  api.use('/analytics', analyticsRouter(ctx));
  api.use('/foreign-income', foreignIncomeRouter(ctx));
  api.use(notFoundHandler);

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
