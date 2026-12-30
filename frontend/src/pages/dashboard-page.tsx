import { ArrowRight, Landmark, Users, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Kpi } from '@/features/analytics/widgets';
import { TrendChart } from '@/features/analytics/widgets';
import { useOverview } from '@/features/analytics/queries';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership, useMe } from '@/features/auth/queries';
import { useMembers } from '@/features/members/queries';
import { useTransactions } from '@/features/transactions/queries';
import { useT } from '@/i18n/provider';
import { formatAmount } from '@/lib/format';
import { rangeFor } from '@/lib/periods';
import type { AnalyticsScope } from '@finansii/shared';

/**
 * Dashboard shell. It shows only real counts from the API plus clearly marked
 * "not available yet" placeholders — no invented financial figures.
 */
export function DashboardPage() {
  const t = useT();
  const { data: me } = useMe();
  const membership = useActiveMembership();
  const accounts = useAccounts(false);
  const members = useMembers();
  const household = membership?.household;
  const accountCount = accounts.data?.length;
  const memberCount = members.data?.length;
  const transactionCount = useTransactions({ page: 1, pageSize: 1 }).data?.total;
  const firstName = me?.user.displayName.split(' ')[0] ?? '';
  const [scope, setScope] = useState<AnalyticsScope>('personal');
  const month = useOverview({ scope, ...rangeFor('thisMonth') });
  const sixMonths = useOverview({ scope, ...rangeFor('last6Months') });

  return (
    <>
      <PageHeader
        title={firstName ? t('dashboard.welcomeName', { name: firstName }) : t('dashboard.welcome')}
        description={household ? t('dashboard.overview', { household: household.name }) : undefined}
        actions={
          <div className="flex items-center gap-2">
            {household?.isDemo && <DemoBadge />}
            <ScopeSwitch value={scope} onChange={setScope} />
          </div>
        }
      />

      <section
        aria-label={t('dashboard.glance')}
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          icon={Landmark}
          label={t('dashboard.stat.accounts')}
          value={accountCount}
          loading={accounts.isPending}
          to="/accounts"
        />
        <StatCard
          icon={Users}
          label={t('dashboard.stat.members')}
          value={memberCount}
          loading={members.isPending}
          to="/members"
        />
        {month.data ? (
          <>
            <Kpi
              label={t('dashboard.kpi.income')}
              value={formatAmount(month.data.summary.income, month.data.currency)}
              tone="positive"
              note={t('dashboard.kpi.thisMonth')}
            />
            <Kpi
              label={t('dashboard.kpi.expenses')}
              value={formatAmount(month.data.summary.expenses, month.data.currency)}
              note={t('dashboard.kpi.thisMonth')}
            />
          </>
        ) : (
          <>
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          {sixMonths.data ? (
            <TrendChart
              data={sixMonths.data}
              title={t('dashboard.trends.title')}
              description={t('dashboard.trends.last6')}
              height={220}
            />
          ) : (
            <Skeleton className="h-72" />
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t('dashboard.start.title')}</CardTitle>
            <CardDescription>{t('dashboard.start.description')}</CardDescription>
          </CardHeader>
          <ol className="flex flex-col gap-3 text-sm">
            <Step done label={t('dashboard.start.household')} />
            <Step
              done={(accountCount ?? 0) > 0}
              label={t('dashboard.start.account')}
              to="/accounts"
            />
            <Step done={(memberCount ?? 0) > 1} label={t('dashboard.start.invite')} to="/members" />
            <Step
              done={(transactionCount ?? 0) > 0}
              label={t('dashboard.start.import')}
              to="/imports"
            />
          </ol>
        </Card>
      </div>
    </>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  loading,
  to,
}: {
  icon: LucideIcon;
  label: string;
  value: number | undefined;
  loading: boolean;
  to: string;
}) {
  const t = useT();
  return (
    <Card className="gap-2">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-sm">{label}</span>
        <Icon className="size-4" aria-hidden="true" />
      </div>
      {loading ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        <p className="tabular text-3xl font-semibold">{value ?? '—'}</p>
      )}
      <Button asChild variant="link" className="h-auto justify-start p-0 text-xs">
        <Link to={to}>
          {t('dashboard.stat.manage')} <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </Card>
  );
}

function Step({
  done = false,
  label,
  to,
  note,
  icon: Icon,
}: {
  done?: boolean;
  label: string;
  to?: string;
  note?: string;
  icon?: LucideIcon;
}) {
  const t = useT();
  return (
    <li className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.65rem] ${
          done
            ? 'border-success bg-success text-primary-foreground'
            : 'border-input text-muted-foreground'
        }`}
      >
        {done ? '✓' : Icon ? <Icon className="size-3" /> : ''}
      </span>
      <span className="flex-1">
        {to && !done ? (
          <Link to={to} className="font-medium text-primary hover:underline">
            {label}
          </Link>
        ) : (
          <span className={done ? 'text-muted-foreground line-through' : ''}>{label}</span>
        )}
        {note && <span className="block text-xs text-muted-foreground">{note}</span>}
      </span>
      <span className="sr-only">
        {done ? t('dashboard.step.completed') : t('dashboard.step.notCompleted')}
      </span>
    </li>
  );
}

function ScopeSwitch({
  value,
  onChange,
}: {
  value: AnalyticsScope;
  onChange: (scope: AnalyticsScope) => void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t('dashboard.scope.label')}
      className="inline-flex rounded-md border bg-card p-0.5 text-sm"
    >
      {(['personal', 'family'] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`rounded px-3 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            value === option ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
          }`}
        >
          {t(`dashboard.scope.${option}`)}
        </button>
      ))}
    </div>
  );
}
