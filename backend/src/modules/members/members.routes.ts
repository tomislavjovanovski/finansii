import { Router } from 'express';
import {
  acceptInvitationSchema,
  inviteMemberSchema,
  updateMemberSchema,
  uuidSchema,
} from '@finansii/shared';
import { authOf, householdOf, requireAuth, requireHousehold } from '../../middleware/session';
import { parse } from '../../shared/validate';
import type { AppContext } from '../../types';
import { AuthService } from '../auth/auth.service';
import { MembersService } from './members.service';

export function membersRouter(ctx: AppContext): Router {
  const router = Router();
  const service = new MembersService(ctx);
  const authService = new AuthService(ctx);

  const caller = (req: Parameters<typeof householdOf>[0]) => {
    const { auth, membership } = householdOf(req);
    return { userId: auth.user.id, membership, ip: req.ip };
  };

  router.get('/', requireHousehold, async (req, res) => {
    res.json({ data: await service.list(caller(req)) });
  });

  router.get('/invitations', requireHousehold, async (req, res) => {
    res.json({ data: await service.listInvitations(caller(req)) });
  });

  router.post('/invitations', requireHousehold, async (req, res) => {
    const input = parse(inviteMemberSchema, req.body);
    res.status(201).json(await service.invite(caller(req), input));
  });

  // Not household-scoped: the invitation itself determines the household.
  router.post('/invitations/accept', requireAuth, async (req, res) => {
    const auth = authOf(req);
    const { inviteToken } = parse(acceptInvitationSchema, req.body);
    const householdId = await service.acceptInvitation(
      auth.user.id,
      auth.user.email,
      auth.sessionId,
      inviteToken,
      req.ip,
    );
    res.json(await authService.me(auth.user.id, auth.sessionId, householdId));
  });

  router.delete('/invitations/:id', requireHousehold, async (req, res) => {
    await service.revokeInvitation(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  router.patch('/:id', requireHousehold, async (req, res) => {
    const input = parse(updateMemberSchema, req.body);
    res.json(await service.changeRole(caller(req), parse(uuidSchema, req.params['id']), input));
  });

  router.delete('/:id', requireHousehold, async (req, res) => {
    await service.remove(caller(req), parse(uuidSchema, req.params['id']));
    res.status(204).end();
  });

  return router;
}
