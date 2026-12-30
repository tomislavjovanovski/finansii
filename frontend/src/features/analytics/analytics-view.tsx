import type { AnalyticsScope } from '@finansii/shared';
import { ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { useI18n } from '@/i18n/provider';
import { formatAmount } from '@/lib/format';
import { PERIOD_PRESETS, rangeFor, todayIso, type PeriodPreset } from '@/lib/periods';
import { ForeignIncomeCard } from './foreign-income-card';
import { useForeignIncome, useOverview } from './queries';
import { CategoryBreakdown, KpiRow, MerchantList, TrendChart } from './widgets';

/** Report controls + the figures for one scope. Personal Finance and Family Overview are this view. */
export function AnalyticsView({ scope }: { scope: AnalyticsScope }) {
  const { t } = useI18n();
  const membership = useActiveMembership();
  const accounts = useAccounts(true);

  const [preset, setPreset] = useState<PeriodPreset>('thisMonth');
  const [custom, setCustom] = useState({ from: rangeFor('thisYear').from, to: todayIso() });
  const [accountId, setAccountId] = useState('');
  const [currency, setCurrency] = useState('');

  const range = preset === 'custom' ? custom : rangeFor(preset);
  const validRange = range.from !== '' && range.to !== '' && range.from <= range.to;
  const query = useOverview({
    scope,
    from: validRange ? range.from : rangeFor('thisMonth').from,
    to: validRange ? range.to : rangeFor('thisMonth').to,
    currency: (currency || undefined) as never,
    accountId: accountId || undefined,
  });
  const data = query.data;
  const foreign = useForeignIncome({
    scope,
    from: validRange ? range.from : rangeFor('thisMonth').from,
    to: validRange ? range.to : rangeFor('thisMonth').to,
  });

  const scopedAccounts = (accounts.data ?? []).filter((account) =>
    scope === 'personal'
      ? account.ownerMemberId === membership?.memberId
      : account.visibility === 'SHARED',
  );

  return (
    <div className="flex flex-col gap-5">
      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="an-period" className="mb-1 block text-xs text-muted-foreground">
            {t('analytics.control.period')}
          </label>
          <Select
            id="an-period"
            value={preset}
            onChange={(event) => setPreset(event.target.value as PeriodPreset)}
          >
            {PERIOD_PRESETS.map((value) => (
              <option key={value} value={value}>
                {t(`analytics.period.${value}`)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="an-account" className="mb-1 block text-xs text-muted-foreground">
            {t('analytics.control.account')}
          </label>
          <Select
            id="an-account"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">{t('analytics.control.allAccounts')}</option>
            {scopedAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} ({account.currency})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="an-currency" className="mb-1 block text-xs text-muted-foreground">
            {t('analytics.control.currency')}
          </label>
          <Select
            id="an-currency"
            value={currency || data?.currency || ''}
            onChange={(event) => setCurrency(event.target.value)}
            disabled={!data || data.currencies.length < 2}
          >
            {(data?.currencies.length ? data.currencies : data ? [data.currency] : []).map(
              (code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ),
            )}
          </Select>
        </div>
        {preset === 'custom' && (
          <div className="grid grid-cols-2 gap-2 sm:col-span-2 lg:col-span-1">
            <div>
              <label htmlFor="an-from" className="mb-1 block text-xs text-muted-foreground">
                {t('analytics.control.from')}
              </label>
              <Input
                id="an-from"
                type="date"
                value={custom.from}
                onChange={(event) => setCustom({ ...custom, from: event.target.value })}
              />
            </div>
            <div>
              <label htmlFor="an-to" className="mb-1 block text-xs text-muted-foreground">
                {t('analytics.control.to')}
              </label>
              <Input
                id="an-to"
                type="date"
                value={custom.to}
                onChange={(event) => setCustom({ ...custom, to: event.target.value })}
              />
            </div>
          </div>
        )}
      </Card>

      {!validRange && <Alert variant="error">{t('analytics.control.invalidRange')}</Alert>}

      {query.isPending && <LoadingRows rows={4} />}
      {query.isError && (
        <ErrorState message={t('analytics.error.load')} onRetry={() => void query.refetch()} />
      )}

      {data && data.summary.transactionCount === 0 && data.transfersExcluded.count === 0 && (
        <EmptyState
          icon={ReceiptText}
          title={t(`analytics.empty.${scope}.title`)}
          description={t(`analytics.empty.${scope}.description`)}
          action={
            <Link className="text-sm font-medium text-primary hover:underline" to="/imports">
              {t('analytics.empty.import')}
            </Link>
          }
        />
      )}

      {data && (data.summary.transactionCount > 0 || data.transfersExcluded.count > 0) && (
        <>
          <KpiRow data={data} />

          <div className="grid gap-5 lg:grid-cols-5">
            <div className="min-w-0 lg:col-span-3">
              <TrendChart
                data={data}
                title={t('analytics.trend.title')}
                description={t(`analytics.trend.description.${data.granularity}`)}
              />
            </div>
            <div className="min-w-0 lg:col-span-2">
              <CategoryBreakdown data={data} />
            </div>
          </div>

          {foreign.data && (
            <ForeignIncomeCard
              sources={foreign.data.sources}
              canManage={membership?.role !== 'VIEWER'}
            />
          )}

          <MerchantList data={data} />

          <section aria-label={t('analytics.notes.label')} className="flex flex-col gap-2">
            {data.uncategorized.count > 0 && (
              <Alert variant="warning">
                {t('analytics.notes.uncategorized', {
                  count: data.uncategorized.count,
                  amount: formatAmount(data.uncategorized.amount, data.currency),
                })}{' '}
                <Link className="font-medium underline" to="/transactions?view=review">
                  {t('analytics.notes.review')}
                </Link>
              </Alert>
            )}
            {data.conversionsIn.map((entry) => (
              <Alert key={`in-${entry.currency}`} variant="info">
                {t('analytics.notes.convertedIn', {
                  amount: formatAmount(entry.amount, data.currency),
                  other: formatAmount(entry.otherAmount, entry.currency),
                  currency: entry.currency,
                  rate: entry.rate ?? '—',
                })}
              </Alert>
            ))}
            {data.conversionsOut.map((entry) => (
              <Alert key={`out-${entry.currency}`} variant="info">
                {t('analytics.notes.convertedOut', {
                  amount: formatAmount(entry.amount, data.currency),
                  other: formatAmount(entry.otherAmount, entry.currency),
                  currency: entry.currency,
                })}
              </Alert>
            ))}
            {data.transfersExcluded.count > 0 && (
              <Alert variant="info">
                {t('analytics.notes.transfers', {
                  count: data.transfersExcluded.count,
                  amount: formatAmount(data.transfersExcluded.amount, data.currency),
                })}
              </Alert>
            )}
            {data.pendingCount > 0 && (
              <Alert variant="info">
                {t('analytics.notes.pending', { count: data.pendingCount })}
              </Alert>
            )}
            <p className="text-xs text-muted-foreground">
              {t(`analytics.notes.scope.${scope}`)} {t('analytics.notes.formula')}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
