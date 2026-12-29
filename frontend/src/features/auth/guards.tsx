import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { FullPageSpinner, ErrorState } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { useMe } from './queries';

/** Redirects anonymous visitors to the login page. Authorization is always enforced again by the API. */
export function RequireAuth() {
  const { data: me, isPending, isError, refetch } = useMe();
  const location = useLocation();
  const { t } = useI18n();
  if (isPending) return <FullPageSpinner />;
  if (isError) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <ErrorState message={t('common.error.unreachable')} onRetry={() => void refetch()} />
      </div>
    );
  }
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Signed-in users need an active household before reaching the app shell. */
export function RequireHousehold() {
  const { data: me } = useMe();
  if (me && !me.activeHouseholdId) return <Navigate to="/setup" replace />;
  return <Outlet />;
}

/** Login/register pages bounce signed-in users onward. */
export function PublicOnly() {
  const { data: me, isPending } = useMe();
  if (isPending) return <FullPageSpinner />;
  if (me) return <Navigate to={me.activeHouseholdId ? '/' : '/setup'} replace />;
  return <Outlet />;
}
