import { Hourglass } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '@/components/layout/nav';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';

/** Placeholder for modules that are on the roadmap but not built yet. */
export function PlaceholderPage() {
  const { pathname } = useLocation();
  const { t } = useI18n();
  const item = NAV_ITEMS.find((entry) => entry.path === pathname);
  const title = item ? t(item.label) : t('placeholder.comingSoon');

  return (
    <>
      <PageHeader
        title={title}
        actions={
          item?.phase ? (
            <Badge variant="secondary">{t('placeholder.planned', { phase: item.phase })}</Badge>
          ) : undefined
        }
      />
      <EmptyState
        icon={item?.icon ?? Hourglass}
        title={t('placeholder.notBuilt')}
        description={item?.description ? t(item.description) : t('placeholder.roadmap')}
      />
    </>
  );
}
