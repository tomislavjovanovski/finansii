import { Hourglass } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '@/components/layout/nav';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/states';

/** Placeholder for modules that are on the roadmap but not built yet. */
export function PlaceholderPage() {
  const { pathname } = useLocation();
  const item = NAV_ITEMS.find((entry) => entry.path === pathname);
  const title = item?.label ?? 'Coming soon';

  return (
    <>
      <PageHeader
        title={title}
        actions={
          item?.phase ? <Badge variant="secondary">Planned · Phase {item.phase}</Badge> : undefined
        }
      />
      <EmptyState
        icon={item?.icon ?? Hourglass}
        title="This module is not built yet"
        description={item?.description ?? 'It is part of the FINANSII roadmap.'}
      />
    </>
  );
}
