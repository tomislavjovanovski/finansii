import { NavLink } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import { Logo } from './logo';
import { NAV_GROUPS } from './nav';

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-4 text-sidebar-foreground">
      <div className="px-2 pt-1">
        <Logo showTagline />
      </div>
      <nav aria-label={t('layout.nav.main')} className="flex flex-col gap-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-1">
            <h2 className="px-2 text-[0.7rem] font-semibold tracking-wider text-muted-foreground uppercase">
              {t(group.label)}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <li key={item.path}>
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-md px-2 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isActive
                          ? 'bg-accent text-accent-foreground'
                          : 'text-sidebar-foreground/80 hover:bg-accent/60 hover:text-accent-foreground',
                      )
                    }
                  >
                    <item.icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1 leading-tight">{t(item.label)}</span>
                    {item.phase && (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[0.65rem]">
                        {t('common.soon')}
                      </Badge>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
