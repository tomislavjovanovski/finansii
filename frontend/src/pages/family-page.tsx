import { PageHeader } from '@/components/layout/page-header';
import { AnalyticsView } from '@/features/analytics/analytics-view';
import { useI18n } from '@/i18n/provider';

/** The household's shared accounts together. Private accounts and transfers between accounts are left out. */
export function FamilyPage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('nav.item.family')} description={t('family.description')} />
      <AnalyticsView scope="family" />
    </>
  );
}
