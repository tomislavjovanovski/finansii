import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Card } from '@/components/ui/card';
import { Tabs } from '@/components/ui/tabs';
import { useActiveMembership } from '@/features/auth/queries';
import { CategoriesTab } from '@/features/categorization/categories-tab';
import { MerchantsTab } from '@/features/categorization/merchants-tab';
import { RulesTab } from '@/features/categorization/rules-tab';
import { useTransactions } from '@/features/transactions/queries';
import { useI18n } from '@/i18n/provider';

type Tab = 'categories' | 'merchants' | 'rules';
const TABS: readonly Tab[] = ['categories', 'merchants', 'rules'];

/** How much of the data is categorized: the PRD's "≥ 85% automatic" goal, visible instead of assumed. */
function Coverage() {
  const { t } = useI18n();
  const all = useTransactions({ page: 1, pageSize: 1 });
  const uncategorized = useTransactions({ page: 1, pageSize: 1, uncategorized: true });
  const review = useTransactions({ page: 1, pageSize: 1, needsReview: true });
  const total = all.data?.total;
  if (total === undefined || total === 0) return null;
  const missing = uncategorized.data?.total ?? 0;
  const percent = Math.floor(((total - missing) * 100) / total);
  const toReview = review.data?.total ?? 0;
  return (
    <Card className="mb-5 flex-row flex-wrap items-center gap-x-6 gap-y-2 p-4">
      <div>
        <p className="text-2xl font-semibold tabular">{percent}%</p>
        <p className="text-xs text-muted-foreground">{t('cat.coverage.label')}</p>
      </div>
      <p className="text-sm text-muted-foreground">
        {t('cat.coverage.detail', { categorized: total - missing, total })}
      </p>
      {toReview > 0 && (
        <Link
          to="/transactions?view=review"
          className="ml-auto text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('cat.coverage.review', { count: toReview })}
        </Link>
      )}
    </Card>
  );
}

export function CategoriesPage() {
  const { t } = useI18n();
  const membership = useActiveMembership();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Tab = TABS.includes(requested as Tab) ? (requested as Tab) : 'categories';
  const canManage = membership !== null && membership.role !== 'VIEWER';

  return (
    <>
      <PageHeader title={t('nav.item.categories')} description={t('cat.page.description')} />
      <Coverage />
      <Tabs
        label={t('cat.page.sections')}
        value={tab}
        onChange={(next) => setParams(next === 'categories' ? {} : { tab: next })}
        tabs={TABS.map((value) => ({ value, label: t(`cat.tab.${value}`) }))}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'categories' && <CategoriesTab canManage={canManage} />}
        {tab === 'merchants' && <MerchantsTab canManage={canManage} />}
        {tab === 'rules' && <RulesTab canManage={canManage} />}
      </div>
    </>
  );
}
