import type { ForeignIncomeDto } from '@finansii/shared';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';
import { formatAmount } from '@/lib/format';
import { chartValue } from '@/lib/periods';
import { Plus, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ForeignIncomeManager } from '@/features/foreign-income/manager';

/** A thin bar. The width only draws the share; the exact figures are the text around it. */
function Bar({ percent, tone }: { percent: number; tone: 'primary' | 'warning' }) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div
        className={tone === 'primary' ? 'h-full bg-primary' : 'h-full bg-warning'}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function Source({ source }: { source: ForeignIncomeDto }) {
  const { t } = useI18n();
  const money = (amount: string, currency = source.currency) => formatAmount(amount, currency);
  const received = chartValue(source.received);
  const equivalent = source.spent?.foreignEquivalent ?? null;

  return (
    <section
      aria-label={t('foreign.source', { currency: source.currency })}
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {t('foreign.source', { currency: source.currency })}
        </h3>
        <span className="tabular text-sm">
          {t('foreign.received')}: <strong>{money(source.received)}</strong>
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex justify-between text-sm">
          <span>{t('foreign.converted')}</span>
          <span className="tabular">
            {money(source.convertedOut)}
            {source.convertedShare !== null && (
              <span className="ml-2 text-xs text-muted-foreground">{source.convertedShare}%</span>
            )}
          </span>
        </div>
        <Bar percent={chartValue(source.convertedShare ?? '0')} tone="primary" />
        {source.conversions.map((conversion) => (
          <p
            key={conversion.currency}
            className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"
          >
            {money(conversion.foreignAmount)} <ArrowRight className="size-3" aria-hidden="true" />
            {money(conversion.localAmount, conversion.currency)}
            {conversion.rate && (
              <span>
                ·{' '}
                {t('foreign.rate', {
                  from: source.currency,
                  to: conversion.currency,
                  rate: conversion.rate,
                })}
              </span>
            )}
            <span>· {t('foreign.count', { count: conversion.count })}</span>
          </p>
        ))}
      </div>

      {source.spent && (
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-sm">
            <span>{t('foreign.spent', { currency: source.spent.currency })}</span>
            <span className="tabular">{money(source.spent.amount, source.spent.currency)}</span>
          </div>
          {equivalent !== null && (
            <>
              <Bar
                percent={received > 0 ? (chartValue(equivalent) * 100) / received : 0}
                tone="warning"
              />
              <p className="text-xs text-muted-foreground">
                {t('foreign.equivalent', { amount: money(equivalent) })}
              </p>
            </>
          )}
        </div>
      )}

      <div className="flex justify-between border-t pt-2 text-sm">
        <span>{t('foreign.remaining', { currency: source.currency })}</span>
        <span className="tabular font-medium">{money(source.remaining)}</span>
      </div>
    </section>
  );
}

export function ForeignIncomeCard({
  sources,
  canManage,
}: {
  sources: ForeignIncomeDto[];
  canManage: boolean;
}) {
  const { t } = useI18n();
  // The dialog is owned here, not by a button, so it stays open when the card changes shape
  // (for example from the invitation to the tracker after the first income is added).
  const [managing, setManaging] = useState(false);
  const manager = canManage ? (
    <ForeignIncomeManager open={managing} onOpenChange={setManaging} />
  ) : null;

  if (sources.length === 0) {
    return canManage ? (
      <>
        <Card className="flex-row flex-wrap items-center justify-between gap-3 border-dashed shadow-none">
          <div className="max-w-xl">
            <h2 className="text-sm font-semibold">{t('foreign.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('foreign.cta')}</p>
          </div>
          <Button variant="outline" onClick={() => setManaging(true)}>
            <Plus aria-hidden="true" /> {t('foreignIncome.setup')}
          </Button>
        </Card>
        {manager}
      </>
    ) : null;
  }
  return (
    <>
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>{t('foreign.title')}</CardTitle>
            <CardDescription>{t('foreign.description')}</CardDescription>
          </div>
          {canManage && (
            <Button variant="outline" size="sm" onClick={() => setManaging(true)}>
              <Settings2 aria-hidden="true" /> {t('foreignIncome.manage')}
            </Button>
          )}
        </CardHeader>
        <div className="grid gap-4 lg:grid-cols-2">
          {sources.map((source) => (
            <Source key={source.currency} source={source} />
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('foreign.note')}</p>
      </Card>
      {manager}
    </>
  );
}
