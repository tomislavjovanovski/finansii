import type { AnalyticsOverviewDto, AnalyticsTrendPointDto } from '@finansii/shared';
import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useI18n } from '@/i18n/provider';
import { formatAmount, formatIsoDate } from '@/lib/format';
import { chartValue } from '@/lib/periods';
import { cn } from '@/lib/utils';

// ---- KPI cards ------------------------------------------------------------------------------------

export function Kpi({
  label,
  value,
  tone = 'default',
  note,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'positive' | 'negative';
  note?: string | undefined;
}) {
  return (
    <Card className="gap-1.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      <p
        className={cn(
          'tabular text-xl font-semibold break-words',
          tone === 'positive' && 'text-success',
          tone === 'negative' && 'text-destructive',
        )}
      >
        {value}
      </p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </Card>
  );
}

export function KpiRow({ data }: { data: AnalyticsOverviewDto }) {
  const { t } = useI18n();
  const money = (amount: string) => formatAmount(amount, data.currency);
  const { summary } = data;
  const net = summary.net;
  return (
    <section
      aria-label={t('analytics.kpi.label')}
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <Kpi
        label={t('analytics.kpi.income')}
        value={money(summary.income)}
        tone="positive"
        note={
          summary.incomeConverted !== '0.00' && !/^-?0(\.0+)?$/.test(summary.incomeConverted)
            ? t('analytics.kpi.includesConverted', { amount: money(summary.incomeConverted) })
            : undefined
        }
      />
      <Kpi label={t('analytics.kpi.expenses')} value={money(summary.expenses)} />
      <Kpi
        label={t('analytics.kpi.net')}
        value={money(net)}
        tone={net.startsWith('-') ? 'negative' : 'positive'}
        note={t('analytics.kpi.netNote')}
      />
      <Kpi
        label={t('analytics.kpi.savingsRate')}
        value={summary.savingsRate === null ? '—' : `${summary.savingsRate}%`}
        note={
          summary.savingsRate === null
            ? t('analytics.kpi.noIncome')
            : t('analytics.kpi.saved', { amount: money(summary.saved) })
        }
      />
    </section>
  );
}

const MK_MONTHS = [
  'јан',
  'фев',
  'мар',
  'апр',
  'мај',
  'јун',
  'јул',
  'авг',
  'сеп',
  'окт',
  'ное',
  'дек',
];

// ---- trend chart ----------------------------------------------------------------------------------

function periodLabel(period: string, granularity: 'day' | 'month', locale: string): string {
  if (granularity === 'day') return formatIsoDate(period).slice(0, 5);
  const [year, month] = period.split('-').map(Number);
  // Browsers often lack Macedonian month names and fall back to Latin text, so they are listed here.
  if (locale.startsWith('mk')) {
    return `${MK_MONTHS[(month ?? 1) - 1] ?? ''} ${String(year ?? 0).slice(2)}`;
  }
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1)));
}

interface Row {
  label: string;
  income: number;
  expenses: number;
  point: AnalyticsTrendPointDto;
}

export function TrendChart({
  data,
  title,
  description,
  height = 280,
}: {
  data: AnalyticsOverviewDto;
  title: string;
  description?: string | undefined;
  height?: number;
}) {
  const { t, locale } = useI18n();
  const rows = useMemo<Row[]>(
    () =>
      data.trend.map((point) => ({
        label: periodLabel(point.period, data.granularity, locale),
        income: chartValue(point.income),
        expenses: chartValue(point.expenses),
        point,
      })),
    [data.trend, data.granularity, locale],
  );
  const compact = useMemo(() => new Intl.NumberFormat(locale, { notation: 'compact' }), [locale]);
  const hasData = data.trend.some((p) => p.income !== '0.00' || p.expenses !== '0.00');

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {hasData ? (
        <>
          <div
            role="img"
            aria-label={t('analytics.trend.aria', { count: rows.length })}
            style={{ height }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                  tickFormatter={(value: number) => compact.format(value)}
                />
                <Tooltip
                  cursor={{ fill: 'var(--accent)', opacity: 0.4 }}
                  content={({ active, payload }) => {
                    const row = payload?.[0]?.payload as Row | undefined;
                    if (!active || !row) return null;
                    return (
                      <div className="rounded-md border bg-popover p-2 text-xs shadow-md">
                        <p className="mb-1 font-medium">{row.label}</p>
                        <p className="text-success">
                          {t('analytics.kpi.income')}:{' '}
                          {formatAmount(row.point.income, data.currency)}
                        </p>
                        <p>
                          {t('analytics.kpi.expenses')}:{' '}
                          {formatAmount(row.point.expenses, data.currency)}
                        </p>
                        <p className="text-muted-foreground">
                          {t('analytics.kpi.net')}: {formatAmount(row.point.net, data.currency)}
                        </p>
                      </div>
                    );
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={28}
                  iconType="circle"
                  formatter={(value: string) =>
                    value === 'income' ? t('analytics.kpi.income') : t('analytics.kpi.expenses')
                  }
                />
                <Bar
                  dataKey="income"
                  fill="var(--success)"
                  isAnimationActive={false}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="expenses"
                  fill="var(--destructive)"
                  isAnimationActive={false}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {/* The same data as text, for screen readers. */}
          <table className="sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">{t('analytics.trend.period')}</th>
                <th scope="col">{t('analytics.kpi.income')}</th>
                <th scope="col">{t('analytics.kpi.expenses')}</th>
              </tr>
            </thead>
            <tbody>
              {data.trend.map((point) => (
                <tr key={point.period}>
                  <th scope="row">{point.period}</th>
                  <td>{formatAmount(point.income, data.currency)}</td>
                  <td>{formatAmount(point.expenses, data.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t('analytics.trend.empty')}
        </p>
      )}
    </Card>
  );
}

// ---- category and merchant breakdowns -------------------------------------------------------------

export function CategoryBreakdown({ data }: { data: AnalyticsOverviewDto }) {
  const { t, categoryName } = useI18n();
  const top = data.categories.slice(0, 10);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('analytics.categories.title')}</CardTitle>
        <CardDescription>{t('analytics.categories.description')}</CardDescription>
      </CardHeader>
      {top.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('analytics.categories.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {top.map((entry) => {
            const label = entry.name
              ? `${entry.parentName ? `${categoryName(entry.parentName)} › ` : ''}${categoryName(entry.name)}`
              : t('analytics.uncategorized');
            // The bar only draws the share; the exact figure is the text next to it.
            const width = Math.max(2, Math.min(100, chartValue(entry.share ?? '0')));
            return (
              <li key={entry.categoryId ?? 'none'} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className={cn('truncate', !entry.name && 'text-muted-foreground')}>
                    {label}
                  </span>
                  <span className="tabular shrink-0 font-medium">
                    {formatAmount(entry.amount, data.currency)}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {entry.share}%
                    </span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div
                    className={cn('h-full rounded-full', entry.name ? 'bg-primary' : 'bg-warning')}
                    style={{ width: `${width}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function MerchantList({ data }: { data: AnalyticsOverviewDto }) {
  const { t } = useI18n();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('analytics.merchants.title')}</CardTitle>
        <CardDescription>{t('analytics.merchants.description')}</CardDescription>
      </CardHeader>
      {data.merchants.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('analytics.merchants.empty')}
        </p>
      ) : (
        <ol className="divide-y">
          {data.merchants.map((merchant) => (
            <li
              key={merchant.merchantId}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span className="truncate">{merchant.name}</span>
              <span className="tabular shrink-0 font-medium">
                {formatAmount(merchant.amount, data.currency)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  ×{merchant.transactionCount}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
