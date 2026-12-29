import {
  ArrowRight,
  Landmark,
  LineChart,
  PiggyBank,
  ReceiptText,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership, useMe } from '@/features/auth/queries';
import { useMembers } from '@/features/members/queries';
import { useT } from '@/i18n/provider';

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
  const firstName = me?.user.displayName.split(' ')[0] ?? '';

  return (
    <>
      <PageHeader
        title={firstName ? t('dashboard.welcomeName', { name: firstName }) : t('dashboard.welcome')}
        description={household ? t('dashboard.overview', { household: household.name }) : undefined}
        actions={household?.isDemo ? <DemoBadge /> : undefined}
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
        <PlannedCard
          icon={ReceiptText}
          label={t('dashboard.planned.incomeExpenses')}
          phase={t('dashboard.phase', { number: 2 })}
        />
        <PlannedCard
          icon={PiggyBank}
          label={t('dashboard.planned.savingsRate')}
          phase={t('dashboard.phase', { number: 4 })}
        />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('dashboard.trends.title')}</CardTitle>
            <CardDescription>{t('dashboard.trends.description')}</CardDescription>
          </CardHeader>
          <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center">
            <LineChart className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="max-w-xs text-sm text-muted-foreground">{t('dashboard.trends.empty')}</p>
          </div>
        </Card>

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
              label={t('dashboard.start.import')}
              note={t('dashboard.start.importNote')}
              icon={Upload}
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

function PlannedCard({
  icon: Icon,
  label,
  phase,
}: {
  icon: LucideIcon;
  label: string;
  phase: string;
}) {
  const t = useT();
  return (
    <Card className="gap-2 border-dashed bg-muted/30 shadow-none">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-sm">{label}</span>
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <p
        className="text-3xl font-semibold text-muted-foreground/60"
        aria-label={t('dashboard.planned.unavailable')}
      >
        —
      </p>
      <p className="text-xs text-muted-foreground">{t('dashboard.planned.note', { phase })}</p>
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
