import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/layout/app-layout';
import { NAV_ITEMS } from '@/components/layout/nav';
import { PublicOnly, RequireAuth, RequireHousehold } from '@/features/auth/guards';
import { AccountsPage } from '@/pages/accounts-page';
import { CategoriesPage } from '@/pages/categories-page';
import { DashboardPage } from '@/pages/dashboard-page';
import { FamilyPage } from '@/pages/family-page';
import { ImportBatchPage } from '@/pages/import-batch-page';
import { ImportCenterPage } from '@/pages/imports-page';
import { LoginPage } from '@/pages/login-page';
import { MembersPage } from '@/pages/members-page';
import { NotFoundPage } from '@/pages/not-found-page';
import { PersonalPage } from '@/pages/personal-page';
import { PlaceholderPage } from '@/pages/placeholder-page';
import { RegisterPage } from '@/pages/register-page';
import { SettingsPage } from '@/pages/settings-page';
import { SetupPage } from '@/pages/setup-page';
import { TransactionsPage } from '@/pages/transactions-page';

const LIVE: Record<string, React.ReactNode> = {
  '/': <DashboardPage />,
  '/personal': <PersonalPage />,
  '/family': <FamilyPage />,
  '/accounts': <AccountsPage />,
  '/transactions': <TransactionsPage />,
  '/imports': <ImportCenterPage />,
  '/categories': <CategoriesPage />,
  '/members': <MembersPage />,
  '/settings': <SettingsPage />,
};

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/setup" element={<SetupPage />} />
        <Route element={<RequireHousehold />}>
          <Route element={<AppLayout />}>
            {NAV_ITEMS.map((item) => (
              <Route
                key={item.path}
                path={item.path === '/' ? undefined : item.path}
                index={item.path === '/'}
                element={LIVE[item.path] ?? <PlaceholderPage />}
              />
            ))}
            <Route path="/imports/:id" element={<ImportBatchPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="/index.html" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
