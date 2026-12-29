import { zodResolver } from '@hookform/resolvers/zod';
import {
  acceptInvitationSchema,
  createHouseholdSchema,
  CURRENCIES,
  type AcceptInvitationInput,
  type MeDto,
  type MembershipDto,
} from '@finansii/shared';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { AuthShell } from '@/features/auth/auth-shell';
import { useLogout, useMe, useSessionSetter } from '@/features/auth/queries';
import { useI18n } from '@/i18n/provider';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';

type CreateValues = z.input<typeof createHouseholdSchema>;

export function SetupPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const setSession = useSessionSetter();
  const logout = useLogout();
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const createForm = useForm<CreateValues>({
    resolver: zodResolver(createHouseholdSchema),
    defaultValues: { name: '', baseCurrency: 'MKD' },
  });
  const joinForm = useForm<AcceptInvitationInput>({
    resolver: zodResolver(acceptInvitationSchema),
  });

  const create = useMutation({
    mutationFn: (values: CreateValues) =>
      api<MembershipDto>('/households', { method: 'POST', body: values }),
    onSuccess: (membership) => {
      if (!me) return;
      const next: MeDto = {
        ...me,
        memberships: [...me.memberships, membership],
        activeHouseholdId: membership.household.id,
      };
      setSession(next);
      void navigate('/', { replace: true });
    },
    onError: (error) => setCreateError(applyApiError(error, createForm.setError)),
  });

  const join = useMutation({
    mutationFn: (values: AcceptInvitationInput) =>
      api<MeDto>('/members/invitations/accept', { method: 'POST', body: values }),
    onSuccess: (next) => {
      setSession(next);
      void navigate('/', { replace: true });
    },
    onError: (error) => setJoinError(applyApiError(error, joinForm.setError)),
  });

  const hasHouseholds = (me?.memberships.length ?? 0) > 0;

  return (
    <AuthShell
      title={t('auth.setup.title')}
      description={t('auth.setup.description')}
      footer={
        <>
          {hasHouseholds && (
            <Button variant="link" className="h-auto p-0" onClick={() => void navigate('/')}>
              {t('auth.setup.backToDashboard')}
            </Button>
          )}
          {hasHouseholds && ' · '}
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() =>
              logout.mutate(undefined, {
                onSettled: () => void navigate('/login', { replace: true }),
              })
            }
          >
            {t('auth.setup.signOut')}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={createForm.handleSubmit((values) => {
          setCreateError(null);
          create.mutate(values);
        })}
      >
        {createError && <Alert variant="error">{createError}</Alert>}
        <Field
          id="household-name"
          label={t('auth.setup.householdName')}
          error={createForm.formState.errors.name?.message}
        >
          <Input
            id="household-name"
            placeholder={t('auth.setup.householdNamePlaceholder')}
            aria-invalid={!!createForm.formState.errors.name}
            aria-describedby={createForm.formState.errors.name ? 'household-name-error' : undefined}
            {...createForm.register('name')}
          />
        </Field>
        <Field
          id="household-currency"
          label={t('auth.setup.baseCurrency')}
          hint={t('auth.setup.baseCurrencyHint')}
          error={createForm.formState.errors.baseCurrency?.message}
        >
          <Select id="household-currency" {...createForm.register('baseCurrency')}>
            {CURRENCIES.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t('auth.setup.createSubmit')}
        </Button>
      </form>

      <Card className="gap-3 bg-muted/40 p-4 shadow-none">
        <CardHeader>
          <CardTitle>{t('auth.setup.haveInvitation')}</CardTitle>
          <CardDescription>
            {t('auth.setup.haveInvitationHint')}
          </CardDescription>
        </CardHeader>
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={joinForm.handleSubmit((values) => {
            setJoinError(null);
            join.mutate(values);
          })}
        >
          {joinError && <Alert variant="error">{joinError}</Alert>}
          <Field
            id="invite-token"
            label={t('auth.setup.invitationCode')}
            error={joinForm.formState.errors.inviteToken?.message}
          >
            <Input id="invite-token" autoComplete="off" {...joinForm.register('inviteToken')} />
          </Field>
          <Button type="submit" variant="outline" disabled={join.isPending}>
            {join.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {t('auth.setup.joinSubmit')}
          </Button>
        </form>
      </Card>
    </AuthShell>
  );
}
