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

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** `undefined` = available now; otherwise the roadmap phase that delivers it. */
  phase?: number;
  description?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', path: '/', icon: LayoutDashboard },
      {
        label: 'Personal Finance',
        path: '/personal',
        icon: UserRound,
        phase: 4,
        description: 'Your own accounts, spending and trends in one personal view.',
      },
      {
        label: 'Family Overview',
        path: '/family',
        icon: UsersRound,
        phase: 4,
        description:
          'Consolidated finances across the household, with internal transfers excluded.',
      },
    ],
  },
  {
    label: 'Money',
    items: [
      {
        label: 'Transactions',
        path: '/transactions',
        icon: ReceiptText,
        phase: 2,
        description:
          'A unified list of income, expenses, transfers and refunds across all accounts.',
      },
      { label: 'Bank Accounts', path: '/accounts', icon: Landmark },
      {
        label: 'Import Center',
        path: '/imports',
        icon: Upload,
        phase: 2,
        description:
          'Import NLB, Stopanska Banka and Komercijalna Banka statements (XLSX/CSV) with duplicate detection.',
      },
      {
        label: 'Categories & Merchants',
        path: '/categories',
        icon: FolderTree,
        phase: 3,
        description: 'Categories, merchants and rules that categorize transactions automatically.',
      },
    ],
  },
  {
    label: 'Planning',
    items: [
      {
        label: 'Analytics',
        path: '/analytics',
        icon: BarChart3,
        phase: 4,
        description: 'Monthly and yearly reports, category and merchant analysis, savings rate.',
      },
      {
        label: 'Budget Planner',
        path: '/budget',
        icon: PiggyBank,
        phase: 5,
        description: 'Realistic budgets built from your income, obligations and goals.',
      },
      {
        label: 'Savings Goals',
        path: '/goals',
        icon: Target,
        phase: 5,
        description: 'Targets, contributions and progress toward what matters to you.',
      },
      {
        label: 'Financial Insights',
        path: '/insights',
        icon: Lightbulb,
        phase: 5,
        description: 'Transparent, rule-based insights that show exactly how they were computed.',
      },
    ],
  },
  {
    label: 'Household',
    items: [
      { label: 'Household Members', path: '/members', icon: Users },
      { label: 'Settings', path: '/settings', icon: Settings },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);
