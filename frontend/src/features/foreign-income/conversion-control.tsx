import { parseDecimalToMinor, impliedRate, type TransactionDto } from '@finansii/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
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
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { formatAmount, formatMoney } from '@/lib/format';
import { useClearConversion, useForeignIncomeSources, useMarkConversion } from './queries';

/** The rate the person's own two amounts imply, or null while the input is incomplete or invalid. */
function previewRate(
  tx: TransactionDto,
  foreignAmount: string,
  foreignCurrency: string,
): string | null {
  try {
    const local = parseDecimalToMinor(tx.amount.amount, tx.amount.currency);
    const foreign = parseDecimalToMinor(foreignAmount, foreignCurrency as never);
    return foreign > 0n
      ? impliedRate(local, tx.amount.currency, foreign, foreignCurrency as never)
      : null;
  } catch {
    return null;
  }
}

/**
 * For an incoming payment: "this came from converting part of my foreign income". Shows what it was marked as,
 * or offers to mark it. Only offered when a foreign income in another currency has been declared.
 */
export function ForeignConversionControl({ tx }: { tx: TransactionDto }) {
  const { t } = useI18n();
  const sources = useForeignIncomeSources();
  const mark = useMarkConversion();
  const clear = useClearConversion();
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const candidates = (sources.data ?? []).filter(
    (source) => source.isActive && source.currency !== tx.amount.currency,
  );
  const isIncoming = tx.type === 'INCOME' && !tx.amount.amount.startsWith('-') && !tx.transfer;
  if (!isIncoming) return null;
  if (!tx.foreignConversion && candidates.length === 0) return null;

  const chosen = candidates.find((source) => source.id === sourceId);
  const rate = chosen ? previewRate(tx, amount, chosen.currency) : null;

  const start = () => {
    setError(null);
    setSourceId(tx.foreignConversion ? tx.foreignConversion.sourceId : (candidates[0]?.id ?? ''));
    setAmount(tx.foreignConversion?.amount ?? '');
  };

  const submit = () => {
    setError(null);
    mark.mutate(
      { transactionId: tx.id, sourceId, foreignAmount: amount.trim() },
      {
        onSuccess: () => setOpen(false),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : t('common.error.generic')),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) start();
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="mt-0.5 block rounded text-left text-xs text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {tx.foreignConversion
            ? t('foreignIncome.convertedFrom', {
                amount: formatAmount(tx.foreignConversion.amount, tx.foreignConversion.currency),
                name: tx.foreignConversion.sourceName,
              })
            : t('foreignIncome.markConverted')}
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby="conv-description">
        <DialogHeader>
          <DialogTitle>{t('foreignIncome.conversionTitle')}</DialogTitle>
          <DialogDescription id="conv-description">
            {t('foreignIncome.conversionDescription', { payment: formatMoney(tx.amount) })}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {error && <Alert variant="error">{error}</Alert>}
          <Field id="conv-source" label={t('foreignIncome.conversionSource')}>
            <Select
              id="conv-source"
              value={sourceId}
              onChange={(event) => setSourceId(event.target.value)}
            >
              {candidates.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name} ({source.currency})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="conv-amount"
            label={t('foreignIncome.conversionAmount', { currency: chosen?.currency ?? '' })}
            hint={t('foreignIncome.conversionAmountHint')}
          >
            <Input
              id="conv-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </Field>
          {rate && chosen && (
            <p className="text-sm text-muted-foreground" role="status">
              {t('foreignIncome.conversionRate', {
                from: chosen.currency,
                to: tx.amount.currency,
                rate,
              })}
            </p>
          )}
          <div className="flex justify-between gap-2">
            <div>
              {tx.foreignConversion && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive"
                  disabled={clear.isPending}
                  onClick={() => clear.mutate(tx.id, { onSuccess: () => setOpen(false) })}
                >
                  {t('foreignIncome.conversionRemove')}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={mark.isPending || !sourceId || amount.trim() === ''}>
                {mark.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                {t('common.save')}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
