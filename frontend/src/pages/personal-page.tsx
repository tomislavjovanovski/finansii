import { PageHeader } from '@/components/layout/page-header';
import { AnalyticsView } from '@/features/analytics/analytics-view';
import { useActiveMembership } from '@/features/auth/queries';
import { useI18n } from '@/i18n/provider';

/** Income, spending, categories and trends of the signed-in member's own accounts. */
export function PersonalPage() {
  const { t } = useI18n();
  const membership = useActiveMembership();
  return (
    <>
      <PageHeader
        title={t('nav.item.personal')}
        description={t('personal.description')}
        actions={
          membership?.household.isDemo ? (
            <span className="text-xs text-muted-foreground">{t('common.demoData')}</span>
          ) : undefined
        }
      />
      <AnalyticsView scope="personal" />
    </>
  );
}
