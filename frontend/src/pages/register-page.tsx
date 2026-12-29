import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, PASSWORD_MIN_LENGTH, type RegisterInput } from '@finansii/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/provider';
import { AuthShell } from '@/features/auth/auth-shell';
import { useRegister } from '@/features/auth/queries';
import { applyApiError } from '@/lib/form-errors';

export function RegisterPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const inviteToken = params.get('invite') ?? undefined;
  const registerUser = useRegister();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { inviteToken },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const payload: RegisterInput = { ...values };
    if (!payload.inviteToken) delete payload.inviteToken;
    registerUser.mutate(payload, {
      onSuccess: (me) => void navigate(me.activeHouseholdId ? '/' : '/setup', { replace: true }),
      onError: (error) => setFormError(applyApiError(error, setError)),
    });
  });

  return (
    <AuthShell
      title={t('auth.register.title')}
      description={
        inviteToken
          ? t('auth.register.descriptionInvited')
          : t('auth.register.descriptionDefault')
      }
      footer={
        <>
          {t('auth.register.alreadyRegistered')}{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            {t('auth.register.signIn')}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && <Alert variant="error">{formError}</Alert>}
        <Field id="displayName" label={t('auth.register.name')} error={errors.displayName?.message}>
          <Input
            id="displayName"
            autoComplete="name"
            aria-invalid={!!errors.displayName}
            aria-describedby={errors.displayName ? 'displayName-error' : undefined}
            {...register('displayName')}
          />
        </Field>
        <Field id="email" label={t('auth.field.email')} error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? 'email-error' : undefined}
            {...register('email')}
          />
        </Field>
        <Field
          id="password"
          label={t('auth.field.password')}
          error={errors.password?.message}
          hint={t('auth.register.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        >
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? 'password-error' : 'password-hint'}
            {...register('password')}
          />
        </Field>
        {inviteToken && <input type="hidden" {...register('inviteToken')} />}
        <Button type="submit" disabled={registerUser.isPending}>
          {registerUser.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t('auth.register.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
