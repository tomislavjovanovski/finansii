import { zodResolver } from '@hookform/resolvers/zod';
import {
  changePasswordSchema,
  updateHouseholdSchema,
  type ChangePasswordInput,
  type MeDto,
  type MembershipDto,
  type SessionDto,
  type UpdateHouseholdInput,
} from '@finansii/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ErrorState, LoadingRows } from '@/components/ui/states';
import { meKey, useActiveMembership, useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { applyApiError } from '@/lib/form-errors';
import { useTheme, type ThemePreference } from '@/lib/theme';

export function SettingsPage() {
  const { data: me } = useMe();
  const membership = useActiveMembership();
  if (!me) return null;
  const canRename = membership?.role === 'OWNER' || membership?.role === 'ADMIN';

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your profile, appearance, security and household preferences."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>The account you are signed in with.</CardDescription>
          </CardHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Name</dt>
            <dd>{me.user.displayName}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{me.user.email}</dd>
            {membership && (
              <>
                <dt className="text-muted-foreground">Role</dt>
                <dd>
                  <Badge>{membership.role}</Badge>
                </dd>
              </>
            )}
          </dl>
        </Card>

        <AppearanceCard />
        {membership && canRename && <HouseholdCard membership={membership} me={me} />}
        <PasswordCard />
        <SessionsCard />
      </div>
    </>
  );
}

function AppearanceCard() {
  const { preference, setPreference } = useTheme();
  const options: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>Choose how FINANSII looks on this device.</CardDescription>
      </CardHeader>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
        {options.map(({ value, label, icon: Icon }) => (
          <Button
            key={value}
            role="radio"
            aria-checked={preference === value}
            variant={preference === value ? 'default' : 'outline'}
            onClick={() => setPreference(value)}
          >
            <Icon aria-hidden="true" /> {label}
          </Button>
        ))}
      </div>
    </Card>
  );
}

function HouseholdCard({ membership, me }: { membership: MembershipDto; me: MeDto }) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<UpdateHouseholdInput>({
    resolver: zodResolver(updateHouseholdSchema),
    defaultValues: { name: membership.household.name },
  });
  const rename = useMutation({
    mutationFn: (values: UpdateHouseholdInput) =>
      api<MembershipDto>('/households/current', { method: 'PATCH', body: values }),
    onSuccess: (updated) => {
      queryClient.setQueryData<MeDto | null>(meKey, {
        ...me,
        memberships: me.memberships.map((m) =>
          m.household.id === updated.household.id ? updated : m,
        ),
      });
      setMessage({ kind: 'success', text: 'Household renamed.' });
    },
    onError: (error) => {
      const text = applyApiError(error, setError);
      if (text) setMessage({ kind: 'error', text });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Household</CardTitle>
        <CardDescription>Base currency: {membership.household.baseCurrency}</CardDescription>
      </CardHeader>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit((values) => {
          setMessage(null);
          rename.mutate(values);
        })}
      >
        {message && <Alert variant={message.kind}>{message.text}</Alert>}
        <Field id="household-rename" label="Household name" error={errors.name?.message}>
          <Input
            id="household-rename"
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? 'household-rename-error' : undefined}
            {...register('name')}
          />
        </Field>
        <Button type="submit" className="self-start" disabled={rename.isPending}>
          {rename.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Save
        </Button>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema) });
  const change = useMutation({
    mutationFn: (values: ChangePasswordInput) =>
      api<void>('/auth/password', { method: 'POST', body: values }),
    onSuccess: () => {
      reset();
      setMessage({ kind: 'success', text: 'Password changed. Other devices were signed out.' });
    },
    onError: (error) => {
      const text = applyApiError(error, setError);
      if (text) setMessage({ kind: 'error', text });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>Changing your password signs out all your other sessions.</CardDescription>
      </CardHeader>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={handleSubmit((values) => {
          setMessage(null);
          change.mutate(values);
        })}
      >
        {message && <Alert variant={message.kind}>{message.text}</Alert>}
        <Field
          id="current-password"
          label="Current password"
          error={errors.currentPassword?.message}
        >
          <Input
            id="current-password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!errors.currentPassword}
            {...register('currentPassword')}
          />
        </Field>
        <Field id="new-password" label="New password" error={errors.newPassword?.message}>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.newPassword}
            {...register('newPassword')}
          />
        </Field>
        <Button type="submit" className="self-start" disabled={change.isPending}>
          {change.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Change password
        </Button>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => (await api<{ data: SessionDto[] }>('/auth/sessions')).data,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api<void>(`/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Active sessions</CardTitle>
        <CardDescription>Devices currently signed in to your account.</CardDescription>
      </CardHeader>
      {sessions.isPending && <LoadingRows rows={2} />}
      {sessions.isError && (
        <ErrorState
          message="Sessions could not be loaded."
          onRetry={() => void sessions.refetch()}
        />
      )}
      {sessions.data && (
        <ul className="flex flex-col divide-y">
          {sessions.data.map((session) => (
            <li key={session.id} className="flex items-center gap-3 py-2">
              <div className="flex-1 text-sm">
                <p className="font-medium">{session.current ? 'This device' : 'Another device'}</p>
                <p className="text-xs text-muted-foreground">
                  Signed in {formatDate(session.createdAt)} · last active{' '}
                  {formatDate(session.lastSeenAt)}
                </p>
              </div>
              {session.current ? (
                <Badge>Current</Badge>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(session.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
