import { Router, type Response } from 'express';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  setActiveHouseholdSchema,
  uuidSchema,
} from '@finansii/shared';
import {
  authOf,
  requireAuth,
  sessionCookieName,
  sessionCookieOptions,
} from '../../middleware/session';
import type { RateLimiters } from '../../middleware/rateLimit';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { AuthService } from './auth.service';

export function authRouter(ctx: AppContext, limiters: RateLimiters): Router {
  const router = Router();
  const service = new AuthService(ctx);
  const cookieName = sessionCookieName(ctx.config);

  function setSessionCookie(res: Response, token: string): void {
    res.cookie(cookieName, token, sessionCookieOptions(ctx.config));
  }

  function clearSessionCookie(res: Response): void {
    const { maxAge: _maxAge, ...options } = sessionCookieOptions(ctx.config);
    res.clearCookie(cookieName, options);
  }

  router.post('/register', limiters.authIp, async (req, res) => {
    const input = parse(registerSchema, req.body);
    const { token, me } = await service.register(input, req.ip);
    setSessionCookie(res, token);
    res.status(201).json(me);
  });

  router.post('/login', limiters.authIp, limiters.loginAccount, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const { token, me } = await service.login(input, req.ip);
    // Rotate: a login never leaves behind a previously presented session.
    if (req.auth) await service.logout(req.auth.user.id, req.auth.sessionId, req.ip);
    setSessionCookie(res, token);
    res.json(me);
  });

  router.post('/logout', async (req, res) => {
    if (req.auth) await service.logout(req.auth.user.id, req.auth.sessionId, req.ip);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const auth = authOf(req);
    res.json(await service.me(auth.user.id, auth.sessionId, auth.membership?.household.id ?? null));
  });

  router.post('/password', requireAuth, async (req, res) => {
    const auth = authOf(req);
    const input = parse(changePasswordSchema, req.body);
    await service.changePassword(auth.user.id, auth.sessionId, input, req.ip);
    res.status(204).end();
  });

  router.get('/sessions', requireAuth, async (req, res) => {
    const auth = authOf(req);
    res.json({ data: await service.listSessions(auth.user.id, auth.sessionId) });
  });

  router.delete('/sessions/:id', requireAuth, async (req, res) => {
    const auth = authOf(req);
    const id = parse(uuidSchema, req.params['id']);
    await service.revokeSession(auth.user.id, id, req.ip);
    if (id === auth.sessionId) clearSessionCookie(res);
    res.status(204).end();
  });

  router.post('/active-household', requireAuth, async (req, res) => {
    const auth = authOf(req);
    const { householdId } = parse(setActiveHouseholdSchema, req.body);
    await service.setActiveHousehold(auth.user.id, auth.sessionId, householdId);
    res.json(await service.me(auth.user.id, auth.sessionId, householdId));
  });

  return router;
}
