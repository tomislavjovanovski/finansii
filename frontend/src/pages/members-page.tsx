import type { AssignableRole, HouseholdRole, MemberDto } from '@finansii/shared';
import { MailPlus, UserMinus, Users } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useActiveMembership, useMe } from '@/features/auth/queries';
import { assignableRoles, InviteDialog, ROLE_LABELS } from '@/features/members/invite-dialog';
import {
  useChangeRole,
  useInvitations,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
} from '@/features/members/queries';
import { ApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';

/** UI mirror of the server rule: owners manage everyone but owners; admins manage members/viewers. */
function canManage(actor: HouseholdRole, target: HouseholdRole): boolean {
  if (target === 'OWNER') return false;
  return actor === 'OWNER' || (actor === 'ADMIN' && (target === 'MEMBER' || target === 'VIEWER'));
}

export function MembersPage() {
  const membership = useActiveMembership();
  const members = useMembers();
  const actorRole = membership?.role ?? 'VIEWER';
  const canInvite = actorRole === 'OWNER' || actorRole === 'ADMIN';

  return (
    <>
      <PageHeader
        title="Household Members"
        description="People who share this household. Roles control who can change settings, accounts and members."
        actions={canInvite ? <InviteDialog actorRole={actorRole} /> : undefined}
      />

      {members.isPending && <LoadingRows />}
      {members.isError && (
        <ErrorState message="Members could not be loaded." onRetry={() => void members.refetch()} />
      )}
      {members.data && members.data.length === 0 && (
        <EmptyState
          icon={Users}
          title="No members"
          description="This should not happen: a household always has an owner."
        />
      )}
      {members.data && members.data.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Members">
          {members.data.map((member) => (
            <li key={member.id}>
              <MemberRow member={member} actorRole={actorRole} />
            </li>
          ))}
        </ul>
      )}

      {canInvite && <PendingInvitations />}
    </>
  );
}

function MemberRow({ member, actorRole }: { member: MemberDto; actorRole: HouseholdRole }) {
  const { data: me } = useMe();
  const changeRole = useChangeRole();
  const remove = useRemoveMember();
  const isSelf = member.userId === me?.user.id;
  const manageable = canManage(actorRole, member.role);
  const canLeave = isSelf && member.role !== 'OWNER';
  const error = changeRole.error ?? remove.error;

  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="truncate font-medium">
            {member.displayName} {isSelf && <span className="text-muted-foreground">(you)</span>}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {member.email} · Joined {formatDate(member.joinedAt)}
          </p>
        </div>

        {manageable && !isSelf ? (
          <div className="w-44">
            <label className="sr-only" htmlFor={`role-${member.id}`}>
              Role for {member.displayName}
            </label>
            <Select
              id={`role-${member.id}`}
              value={member.role}
              disabled={changeRole.isPending}
              onChange={(event) =>
                changeRole.mutate({ id: member.id, role: event.target.value as AssignableRole })
              }
            >
              {assignableRoles(actorRole).map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <Badge variant={member.role === 'OWNER' ? 'default' : 'secondary'}>
            {ROLE_LABELS[member.role]}
          </Badge>
        )}

        {((manageable && !isSelf) || canLeave) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={remove.isPending}
            onClick={() => {
              const prompt = isSelf
                ? 'Leave this household?'
                : `Remove ${member.displayName} from the household?`;
              if (window.confirm(prompt)) remove.mutate(member.id);
            }}
          >
            <UserMinus aria-hidden="true" /> {isSelf ? 'Leave' : 'Remove'}
          </Button>
        )}
      </div>
      {error instanceof ApiError && <Alert variant="error">{error.message}</Alert>}
    </Card>
  );
}

function PendingInvitations() {
  const invitations = useInvitations(true);
  const revoke = useRevokeInvitation();

  return (
    <section className="mt-8" aria-labelledby="pending-heading">
      <Card>
        <CardHeader>
          <CardTitle id="pending-heading">Pending invitations</CardTitle>
          <CardDescription>Invitation links can be revoked until they are used.</CardDescription>
        </CardHeader>
        {invitations.isPending && <LoadingRows rows={1} />}
        {invitations.isError && <ErrorState message="Invitations could not be loaded." />}
        {invitations.data?.length === 0 && (
          <EmptyState icon={MailPlus} title="No pending invitations" className="py-6" />
        )}
        {invitations.data && invitations.data.length > 0 && (
          <ul className="flex flex-col divide-y">
            {invitations.data.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{invitation.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {ROLE_LABELS[invitation.role]} · expires {formatDate(invitation.expiresAt)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(invitation.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
        {revoke.error instanceof ApiError && <Alert variant="error">{revoke.error.message}</Alert>}
      </Card>
    </section>
  );
}
