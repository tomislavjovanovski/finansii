import {
  BarChart3,
  FolderTree,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  PiggyBank,
  ReceiptText,
  Settings,
  Target,
  Upload,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { MessageKey } from '@/i18n/core';

export interface NavItem {
  label: MessageKey;
  path: string;
  icon: LucideIcon;
  /** `undefined` = available now; otherwise the roadmap phase that delivers it. */
  phase?: number;
  description?: MessageKey;
}

export interface NavGroup {
  label: MessageKey;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'nav.group.overview',
    items: [
      { label: 'nav.item.dashboard', path: '/', icon: LayoutDashboard },
      {
        label: 'nav.item.personal',
        path: '/personal',
        icon: UserRound,
        phase: 4,
        description: 'nav.description.personal',
      },
      {
        label: 'nav.item.family',
        path: '/family',
        icon: UsersRound,
        phase: 4,
        description: 'nav.description.family',
      },
    ],
  },
  {
    label: 'nav.group.money',
    items: [
      {
        label: 'nav.item.transactions',
        path: '/transactions',
        icon: ReceiptText,
        description: 'nav.description.transactions',
      },
      { label: 'nav.item.accounts', path: '/accounts', icon: Landmark },
      {
        label: 'nav.item.imports',
        path: '/imports',
        icon: Upload,
        description: 'nav.description.imports',
      },
      {
        label: 'nav.item.categories',
        path: '/categories',
        icon: FolderTree,
        phase: 3,
        description: 'nav.description.categories',
      },
    ],
  },
  {
    label: 'nav.group.planning',
    items: [
      {
        label: 'nav.item.analytics',
        path: '/analytics',
        icon: BarChart3,
        phase: 4,
        description: 'nav.description.analytics',
      },
      {
        label: 'nav.item.budget',
        path: '/budget',
        icon: PiggyBank,
        phase: 5,
        description: 'nav.description.budget',
      },
      {
        label: 'nav.item.goals',
        path: '/goals',
        icon: Target,
        phase: 5,
        description: 'nav.description.goals',
      },
      {
        label: 'nav.item.insights',
        path: '/insights',
        icon: Lightbulb,
        phase: 5,
        description: 'nav.description.insights',
      },
    ],
  },
  {
    label: 'nav.group.household',
    items: [
      { label: 'nav.item.members', path: '/members', icon: Users },
      { label: 'nav.item.settings', path: '/settings', icon: Settings },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);
