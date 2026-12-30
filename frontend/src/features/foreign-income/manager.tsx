import {
  CURRENCIES,
  createForeignIncomeSourceSchema,
  type CreateForeignIncomeSourceInput,
  type ForeignIncomeSourceDto,
} from '@finansii/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useI18n } from '@/i18n/provider';
import { applyApiError } from '@/lib/form-errors';
import { formatAmount } from '@/lib/format';
import { todayIso } from '@/lib/periods';
import {
  useClearMonth,
  useCreateSource,
  useDeleteSource,
  useForeignIncomeSources,
  useSetMonth,
  useUpdateSource,
} from './queries';

type FormValues = z.input<typeof createForeignIncomeSourceSchema>;

function SourceForm({ source, onDone }: { source?: ForeignIncomeSourceDto; onDone: () => void }) {
  const { t } = useI18n();
  const create = useCreateSource();
  const update = useUpdateSource();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<FormValues, unknown, CreateForeignIncomeSourceInput>({
    resolver: zodResolver(createForeignIncomeSourceSchema),
    defaultValues: source
      ? {
          name: source.name,
          currency: source.currency,
          amount: source.amount,
          dayOfMonth: source.dayOfMonth,
          startMonth: source.startMonth,
          endMonth: source.endMonth,
          visibility: source.visibility,
          isActive: source.isActive,
        }
      : {
          name: '',
          currency: 'USD',
          amount: '',
          dayOfMonth: 5,
          startMonth: todayIso().slice(0, 7),
          endMonth: null,
          visibility: 'SHARED',
          isActive: true,
        },
  });

  const submit = handleSubmit((values) => {
    setFormError(null);
    const done = {
      onSuccess: onDone,
      onError: (error: unknown) => setFormError(applyApiError(error, setError)),
    };
    if (source) {
      // The currency of an existing source is fixed: its history is in that currency.
      const { currency: _currency, ...rest } = values;
      void _currency;
      update.mutate({ id: source.id, ...rest }, done);
    } else {
      create.mutate(values, done);
    }
  });
  const pending = create.isPending || update.isPending;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError && <Alert variant="error">{formError}</Alert>}
      <Field id="fi-name" label={t('foreignIncome.field.name')} error={errors.name?.message}>
        <Input
          id="fi-name"
          placeholder={t('foreignIncome.field.namePlaceholder')}
          {...register('name')}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          id="fi-currency"
          label={t('foreignIncome.field.currency')}
          error={errors.currency?.message}
        >
          <Select id="fi-currency" disabled={source !== undefined} {...register('currency')}>
            {CURRENCIES.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="fi-amount"
          label={t('foreignIncome.field.amount')}
          hint={t('foreignIncome.field.amountHint')}
          error={errors.amount?.message}
          className="sm:col-span-2"
        >
          <Input id="fi-amount" inputMode="decimal" autoComplete="off" {...register('amount')} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          id="fi-day"
          label={t('foreignIncome.field.day')}
          hint={t('foreignIncome.field.dayHint')}
          error={errors.dayOfMonth?.message}
        >
          <Input
            id="fi-day"
            type="number"
            min={1}
            max={31}
            {...register('dayOfMonth', { valueAsNumber: true })}
          />
        </Field>
        <Field
          id="fi-start"
          label={t('foreignIncome.field.start')}
          error={errors.startMonth?.message}
        >
          <Input id="fi-start" type="month" {...register('startMonth')} />
        </Field>
        <Field
          id="fi-end"
          label={t('foreignIncome.field.end')}
          hint={t('foreignIncome.field.endHint')}
          error={errors.endMonth?.message}
        >
          <Input
            id="fi-end"
            type="month"
            {...register('endMonth', { setValueAs: (value: string) => (value ? value : null) })}
          />
        </Field>
      </div>
      <Field
        id="fi-visibility"
        label={t('foreignIncome.field.visibility')}
        hint={t('foreignIncome.field.visibilityHint')}
      >
        <Select id="fi-visibility" {...register('visibility')}>
          <option value="SHARED">{t('common.visibility.SHARED')}</option>
          <option value="PRIVATE">{t('common.visibility.PRIVATE')}</option>
        </Select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" {...register('isActive')} />
        {t('foreignIncome.field.active')}
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {source ? t('common.save') : t('foreignIncome.add')}
        </Button>
      </div>
    </form>
  );
}

function MonthRow({
  source,
  month,
}: {
  source: ForeignIncomeSourceDto;
  month: ForeignIncomeSourceDto['months'][number];
}) {
  const { t } = useI18n();
  const setMonth = useSetMonth();
  const clearMonth = useClearMonth();
  const [value, setValue] = useState(month.amount);
  const [error, setError] = useState<string | null>(null);
  const dirty = value !== month.amount;

  return (
    <tr>
      <td className="py-1.5 pr-3 whitespace-nowrap">{month.month}</td>
      <td className="py-1.5 pr-3">
        <Badge
          variant={month.status === 'counted' ? 'secondary' : 'demo'}
          className="px-1.5 py-0 text-[0.65rem]"
        >
          {t(`foreignIncome.status.${month.status}`)}
        </Badge>
        {month.adjusted && (
          <span className="ml-1 text-[0.65rem] text-muted-foreground">
            {t('foreignIncome.adjusted')}
          </span>
        )}
      </td>
      <td className="py-1.5 pr-2">
        <label htmlFor={`m-${source.id}-${month.month}`} className="sr-only">
          {t('foreignIncome.month.amount', { month: month.month })}
        </label>
        <Input
          id={`m-${source.id}-${month.month}`}
          className="h-8 w-32 text-xs tabular"
          inputMode="decimal"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </td>
      <td className="py-1.5 text-right whitespace-nowrap">
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          disabled={!dirty || setMonth.isPending}
          onClick={() => {
            setError(null);
            setMonth.mutate(
              { id: source.id, month: month.month, amount: value },
              { onError: (err) => setError(err instanceof Error ? err.message : '') },
            );
          }}
        >
          {t('common.save')}
        </Button>
        {month.adjusted && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2"
            aria-label={t('foreignIncome.month.reset', { month: month.month })}
            disabled={clearMonth.isPending}
            onClick={() => clearMonth.mutate({ id: source.id, month: month.month })}
          >
            <RotateCcw className="size-3" aria-hidden="true" />
          </Button>
        )}
        {error && <span className="ml-1 text-xs text-destructive">{error}</span>}
      </td>
    </tr>
  );
}

function SourceCard({ source, onEdit }: { source: ForeignIncomeSourceDto; onEdit: () => void }) {
  const { t } = useI18n();
  const remove = useDeleteSource();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{source.name}</span>
        <Badge variant="secondary">
          {source.visibility === 'SHARED'
            ? t('common.visibility.SHARED')
            : t('common.visibility.PRIVATE')}
        </Badge>
        {!source.isActive && <Badge variant="demo">{t('foreignIncome.inactive')}</Badge>}
        <span className="tabular ml-auto text-sm">
          {formatAmount(source.amount, source.currency)} ·{' '}
          {t('foreignIncome.dayOf', { day: source.dayOfMonth })}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('foreignIncome.edit', { name: source.name })}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('foreignIncome.delete', { name: source.name })}
          onClick={() => setConfirm(true)}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('foreignIncome.since', { month: source.startMonth })}
        {source.endMonth ? ` · ${t('foreignIncome.until', { month: source.endMonth })}` : ''}
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t('foreignIncome.months')}
        </summary>
        <p className="my-2 text-xs text-muted-foreground">{t('foreignIncome.monthsHint')}</p>
        <table className="w-full text-sm">
          <tbody>
            {source.months.map((month) => (
              <MonthRow
                key={`${source.id}-${month.month}-${month.amount}`}
                source={source}
                month={month}
              />
            ))}
          </tbody>
        </table>
      </details>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('foreignIncome.delete', { name: source.name })}
        description={t('foreignIncome.deleteDescription')}
        confirmLabel={t('common.delete')}
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate(source.id, { onSuccess: () => setConfirm(false) })}
      />
    </li>
  );
}

/** Declare income that arrives in another currency every month, and correct single months. */
export function ForeignIncomeManager({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const sources = useForeignIncomeSources();
  const [editing, setEditing] = useState<ForeignIncomeSourceDto | 'new' | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setEditing(null);
      }}
    >
      <DialogContent aria-describedby="fi-description" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('foreignIncome.title')}</DialogTitle>
          <DialogDescription id="fi-description">
            {t('foreignIncome.description')}
          </DialogDescription>
        </DialogHeader>
        {editing ? (
          <SourceForm
            source={editing === 'new' ? undefined : editing}
            onDone={() => setEditing(null)}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {sources.data && sources.data.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {sources.data.map((source) => (
                  <SourceCard key={source.id} source={source} onEdit={() => setEditing(source)} />
                ))}
              </ul>
            ) : (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                {t('foreignIncome.empty')}
              </p>
            )}
            <div className="flex justify-end">
              <Button onClick={() => setEditing('new')}>
                <Plus aria-hidden="true" /> {t('foreignIncome.addNew')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
