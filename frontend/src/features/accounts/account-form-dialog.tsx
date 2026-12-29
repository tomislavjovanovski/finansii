import { zodResolver } from '@hookform/resolvers/zod';
import {
  ACCOUNT_TYPES,
  CURRENCIES,
  createAccountSchema,
  type AccountType,
  type CreateAccountInput,
} from '@finansii/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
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
import type { MessageKey } from '@/i18n/core';
import { useT } from '@/i18n/provider';
import { applyApiError } from '@/lib/form-errors';
import { useBanks, useCreateAccount } from './queries';

type FormValues = z.input<typeof createAccountSchema>;

export const accountTypeKey = (type: AccountType): MessageKey => `accounts.type.${type}`;

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export function AccountFormDialog({ trigger }: { trigger: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const banks = useBanks();
  const create = useCreateAccount();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<FormValues, unknown, CreateAccountInput>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: {
      name: '',
      type: 'CHECKING',
      currency: 'MKD',
      openingBalance: '0',
      visibility: 'SHARED',
    },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    create.mutate(values, {
      onSuccess: () => {
        reset();
        setOpen(false);
      },
      onError: (error) => setFormError(applyApiError(error, setError)),
    });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setFormError(null);
          reset();
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby="account-form-description">
        <DialogHeader>
          <DialogTitle>{t('accounts.form.title')}</DialogTitle>
          <DialogDescription id="account-form-description">
            {t('accounts.form.description')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field id="account-name" label={t('accounts.form.name')} error={errors.name?.message}>
            <Input
              id="account-name"
              placeholder={t('accounts.form.namePlaceholder')}
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'account-name-error' : undefined}
              {...register('name')}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="account-bank" label={t('accounts.form.bank')} error={errors.bankId?.message}>
              <Select
                id="account-bank"
                aria-invalid={!!errors.bankId}
                defaultValue=""
                disabled={banks.isPending}
                {...register('bankId')}
              >
                <option value="" disabled>
                  {banks.isPending
                    ? t('accounts.form.banksLoading')
                    : t('accounts.form.selectBank')}
                </option>
                {banks.data?.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="account-type" label={t('accounts.form.type')} error={errors.type?.message}>
              <Select id="account-type" {...register('type')}>
                {ACCOUNT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(accountTypeKey(type))}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="account-currency"
              label={t('accounts.form.currency')}
              error={errors.currency?.message}
            >
              <Select id="account-currency" {...register('currency')}>
                {CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="account-iban"
              label={t('accounts.form.iban')}
              error={errors.ibanLast4?.message}
            >
              <Input
                id="account-iban"
                maxLength={4}
                autoComplete="off"
                aria-invalid={!!errors.ibanLast4}
                aria-describedby={errors.ibanLast4 ? 'account-iban-error' : undefined}
                {...register('ibanLast4', { setValueAs: emptyToUndefined })}
              />
            </Field>
            <Field
              id="account-balance"
              label={t('accounts.form.openingBalance')}
              error={errors.openingBalance?.message}
              hint={t('accounts.form.openingBalanceHint')}
            >
              <Input
                id="account-balance"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={!!errors.openingBalance}
                aria-describedby={
                  errors.openingBalance ? 'account-balance-error' : 'account-balance-hint'
                }
                {...register('openingBalance')}
              />
            </Field>
            <Field
              id="account-balance-date"
              label={t('accounts.form.balanceDate')}
              error={errors.openingBalanceDate?.message}
            >
              <Input
                id="account-balance-date"
                type="date"
                aria-invalid={!!errors.openingBalanceDate}
                {...register('openingBalanceDate', { setValueAs: emptyToUndefined })}
              />
            </Field>
          </div>

          <Field
            id="account-visibility"
            label={t('accounts.form.visibility')}
            error={errors.visibility?.message}
            hint={t('accounts.form.visibilityHint')}
          >
            <Select id="account-visibility" {...register('visibility')}>
              <option value="SHARED">{t('accounts.form.visibilityShared')}</option>
              <option value="PRIVATE">{t('accounts.form.visibilityPrivate')}</option>
            </Select>
          </Field>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('accounts.form.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
