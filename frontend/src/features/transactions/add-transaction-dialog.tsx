import { zodResolver } from '@hookform/resolvers/zod';
import { createTransactionSchema, type CreateTransactionInput } from '@finansii/shared';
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
import { useAccounts } from '@/features/accounts/queries';
import { useI18n } from '@/i18n/provider';
import { applyApiError } from '@/lib/form-errors';
import { useCreateTransaction } from './queries';

type FormValues = z.input<typeof createTransactionSchema>;

export function AddTransactionDialog({ trigger }: { trigger: React.ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const accounts = useAccounts(false);
  const create = useCreateTransaction();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<FormValues, unknown, CreateTransactionInput>({
    resolver: zodResolver(createTransactionSchema),
    defaultValues: { description: '', amount: '', status: 'COMPLETED' },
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
      <DialogContent aria-describedby="add-tx-description">
        <DialogHeader>
          <DialogTitle>{t('transactions.add.title')}</DialogTitle>
          <DialogDescription id="add-tx-description">
            {t('transactions.add.description')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field
            id="tx-account"
            label={t('transactions.add.account')}
            error={errors.accountId?.message}
          >
            <Select id="tx-account" defaultValue="" {...register('accountId')}>
              <option value="" disabled>
                {t('transactions.add.selectAccount')}
              </option>
              {accounts.data?.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="tx-date"
              label={t('transactions.add.date')}
              error={errors.transactionDate?.message}
            >
              <Input id="tx-date" type="date" {...register('transactionDate')} />
            </Field>
            <Field
              id="tx-amount"
              label={t('transactions.add.amount')}
              error={errors.amount?.message}
              hint={t('transactions.add.amountHint')}
            >
              <Input
                id="tx-amount"
                inputMode="decimal"
                autoComplete="off"
                {...register('amount')}
              />
            </Field>
          </div>
          <Field
            id="tx-description"
            label={t('transactions.add.descriptionField')}
            error={errors.description?.message}
          >
            <Input id="tx-description" {...register('description')} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('transactions.add.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
