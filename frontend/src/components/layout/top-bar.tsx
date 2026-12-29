import { Building2, ChevronDown, LogOut, Menu, Settings } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useActiveMembership, useLogout, useMe, useSwitchHousehold } from '@/features/auth/queries';
import { ThemeToggle } from './theme-toggle';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function TopBar({ onOpenNav }: { onOpenNav: () => void }) {
  const { data: me } = useMe();
  const membership = useActiveMembership();
  const logout = useLogout();
  const switchHousehold = useSwitchHousehold();
  const navigate = useNavigate();

  if (!me) return null;
  const household = membership?.household;

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur md:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label="Open navigation"
        onClick={onOpenNav}
      >
        <Menu aria-hidden="true" />
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="min-w-0 gap-2 px-2" aria-label="Household">
            <Building2 className="text-muted-foreground" aria-hidden="true" />
            <span className="max-w-40 truncate font-semibold sm:max-w-64">
              {household?.name ?? 'No household'}
            </span>
            <ChevronDown className="text-muted-foreground" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Households</DropdownMenuLabel>
          {me.memberships.map((m) => (
            <DropdownMenuItem
              key={m.household.id}
              onSelect={() => {
                if (m.household.id !== me.activeHouseholdId) {
                  switchHousehold.mutate(m.household.id, { onSuccess: () => void navigate('/') });
                }
              }}
            >
              <span className="flex-1 truncate">{m.household.name}</span>
              {m.household.id === me.activeHouseholdId && <Badge>Active</Badge>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void navigate('/setup')}>
            Create or join a household…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {household?.isDemo && <DemoBadge className="hidden sm:inline-flex" />}

      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="gap-2 px-1.5" aria-label="User menu">
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
              >
                {initials(me.user.displayName)}
              </span>
              <span className="hidden max-w-32 truncate text-sm sm:inline">
                {me.user.displayName}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              <span>{me.user.displayName}</span>
              <span className="text-xs font-normal text-muted-foreground">{me.user.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void navigate('/settings')}>
              <Settings aria-hidden="true" /> Settings
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                logout.mutate(undefined, {
                  onSettled: () => void navigate('/login', { replace: true }),
                })
              }
            >
              <LogOut aria-hidden="true" /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
