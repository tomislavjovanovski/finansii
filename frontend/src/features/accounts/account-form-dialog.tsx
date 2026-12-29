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
import { applyApiError } from '@/lib/form-errors';
import { useBanks, useCreateAccount } from './queries';

type FormValues = z.input<typeof createAccountSchema>;

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  CHECKING: 'Checking account',
  SAVINGS: 'Savings account',
  CARD: 'Debit card',
  CREDIT_CARD: 'Credit card',
  CASH: 'Cash',
  OTHER: 'Other',
};

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export function AccountFormDialog({ trigger }: { trigger: React.ReactNode }) {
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
          <DialogTitle>Add a bank account</DialogTitle>
          <DialogDescription id="account-form-description">
            Only descriptive details are stored. Never enter passwords, PINs or card numbers.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field id="account-name" label="Account name" error={errors.name?.message}>
            <Input
              id="account-name"
              placeholder="e.g. Main checking"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'account-name-error' : undefined}
              {...register('name')}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="account-bank" label="Bank" error={errors.bankId?.message}>
              <Select
                id="account-bank"
                aria-invalid={!!errors.bankId}
                defaultValue=""
                disabled={banks.isPending}
                {...register('bankId')}
              >
                <option value="" disabled>
                  {banks.isPending ? 'Loading banks…' : 'Select a bank'}
                </option>
                {banks.data?.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="account-type" label="Type" error={errors.type?.message}>
              <Select id="account-type" {...register('type')}>
                {ACCOUNT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {ACCOUNT_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="account-currency" label="Currency" error={errors.currency?.message}>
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
              label="Last 4 of IBAN (optional)"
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
              label="Opening balance"
              error={errors.openingBalance?.message}
              hint="Use a dot for decimals, e.g. 1250.50"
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
              label="Balance date (optional)"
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
            label="Who can see this account"
            error={errors.visibility?.message}
            hint="Private accounts are visible only to you, not to other household members."
          >
            <Select id="account-visibility" {...register('visibility')}>
              <option value="SHARED">Shared with the household</option>
              <option value="PRIVATE">Private (only me)</option>
            </Select>
          </Field>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Add account
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
