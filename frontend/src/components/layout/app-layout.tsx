import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/i18n/provider';
import { SidebarNav } from './sidebar';
import { TopBar } from './top-bar';

export function AppLayout() {
  const { t } = useI18n();
  // The drawer closes itself through SidebarNav's onNavigate when a link is chosen.
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('layout.skipToContent')}
      </a>
      <aside className="sticky top-0 hidden h-dvh border-r bg-sidebar lg:block">
        <SidebarNav />
      </aside>

      <Dialog open={navOpen} onOpenChange={setNavOpen}>
        <DialogContent side="left" aria-describedby={undefined}>
          <DialogTitle className="sr-only">{t('layout.nav.title')}</DialogTitle>
          <DialogDescription className="sr-only">
            {t('layout.nav.menuDescription')}
          </DialogDescription>
          <SidebarNav onNavigate={() => setNavOpen(false)} />
        </DialogContent>
      </Dialog>

      <div className="flex min-w-0 flex-col">
        <TopBar onOpenNav={() => setNavOpen(true)} />
        <main id="main" className="flex-1 p-4 md:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
