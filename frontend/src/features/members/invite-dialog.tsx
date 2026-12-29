import { zodResolver } from '@hookform/resolvers/zod';
import {
  inviteMemberSchema,
  type CreatedInvitationDto,
  type HouseholdRole,
  type InviteMemberInput,
} from '@finansii/shared';
import { Check, Copy, Loader2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { applyApiError } from '@/lib/form-errors';
import { useInviteMember } from './queries';

export const ROLE_LABELS: Record<HouseholdRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MEMBER: 'Member',
  VIEWER: 'Viewer (read-only)',
};

/** Mirrors the server policy for UI convenience only; the API enforces it. */
export function assignableRoles(actor: HouseholdRole): ('ADMIN' | 'MEMBER' | 'VIEWER')[] {
  if (actor === 'OWNER') return ['ADMIN', 'MEMBER', 'VIEWER'];
  if (actor === 'ADMIN') return ['MEMBER', 'VIEWER'];
  return [];
}

export function InviteDialog({ actorRole }: { actorRole: HouseholdRole }) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CreatedInvitationDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const invite = useInviteMember();
  const roles = assignableRoles(actorRole);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<InviteMemberInput>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: { email: '', role: roles.includes('MEMBER') ? 'MEMBER' : 'VIEWER' },
  });

  const link = created
    ? `${window.location.origin}/register?invite=${encodeURIComponent(created.inviteToken)}`
    : '';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setCreated(null);
          setCopied(false);
          setFormError(null);
          reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden="true" /> Invite member
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby="invite-description">
        <DialogHeader>
          <DialogTitle>{created ? 'Invitation created' : 'Invite a household member'}</DialogTitle>
          <DialogDescription id="invite-description">
            {created
              ? 'Email delivery is not available yet. Share this link with the invited person yourself.'
              : 'They join with the role you choose. The invitation expires in 7 days.'}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="flex flex-col gap-3">
            <Alert variant="warning">
              This link is shown only once. It works only for {created.email}.
            </Alert>
            <Input
              readOnly
              value={link}
              aria-label="Invitation link"
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(() => setCopied(true));
                }}
              >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={handleSubmit((values) => {
              setFormError(null);
              invite.mutate(values, {
                onSuccess: setCreated,
                onError: (error) => setFormError(applyApiError(error, setError)),
              });
            })}
          >
            {formError && <Alert variant="error">{formError}</Alert>}
            <Field id="invite-email" label="Email" error={errors.email?.message}>
              <Input
                id="invite-email"
                type="email"
                autoComplete="off"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? 'invite-email-error' : undefined}
                {...register('email')}
              />
            </Field>
            <Field id="invite-role" label="Role" error={errors.role?.message}>
              <Select id="invite-role" {...register('role')}>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={invite.isPending}>
                {invite.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                Create invitation
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
