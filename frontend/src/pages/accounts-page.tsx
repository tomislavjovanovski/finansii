import type { AccountDto } from '@finansii/shared';
import {
  Archive,
  ArchiveRestore,
  Landmark,
  Lock,
  MoreHorizontal,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Alert } from '@/components/ui/alert';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { AccountFormDialog, accountTypeKey } from '@/features/accounts/account-form-dialog';
import { useAccounts, useDeleteAccount, useUpdateAccount } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { useT } from '@/i18n/provider';
import { formatMoney } from '@/lib/format';

export function AccountsPage() {
  const t = useT();
  const membership = useActiveMembership();
  const [showArchived, setShowArchived] = useState(false);
  const accounts = useAccounts(showArchived);
  const canCreate = membership !== null && membership.role !== 'VIEWER';

  const addButton = (
    <Button>
      <Plus aria-hidden="true" /> {t('accounts.add')}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={t('accounts.title')}
        description={t('accounts.description')}
        actions={canCreate ? <AccountFormDialog trigger={addButton} /> : undefined}
      />

      <div className="mb-4 flex items-center gap-2">
        <input
          id="show-archived"
          type="checkbox"
          className="size-4 accent-primary"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
        <label htmlFor="show-archived" className="text-sm">
          {t('accounts.showInactive')}
        </label>
      </div>

      {accounts.isPending && <LoadingRows />}
      {accounts.isError && (
        <ErrorState message={t('accounts.loadError')} onRetry={() => void accounts.refetch()} />
      )}
      {accounts.data?.length === 0 && (
        <EmptyState
          icon={Landmark}
          title={t('accounts.empty.title')}
          description={canCreate ? t('accounts.empty.canCreate') : t('accounts.empty.readOnly')}
          action={canCreate ? <AccountFormDialog trigger={addButton} /> : undefined}
        />
      )}
      {accounts.data && accounts.data.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {accounts.data.map((account) => (
            <li key={account.id}>
              <AccountCard account={account} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AccountCard({ account }: { account: AccountDto }) {
  const t = useT();
  const membership = useActiveMembership();
  const update = useUpdateAccount();
  const remove = useDeleteAccount();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const role = membership?.role;
  const canModify =
    role !== undefined &&
    role !== 'VIEWER' &&
    (account.ownerMemberId === membership?.memberId ||
      (account.visibility === 'SHARED' && (role === 'OWNER' || role === 'ADMIN')));

  return (
    <Card className={account.isArchived ? 'opacity-70' : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-base font-semibold">{account.name}</h2>
          <p className="text-sm text-muted-foreground">
            {account.bank.name} · {t(accountTypeKey(account.type))}
            {account.ibanLast4 && ` · …${account.ibanLast4}`}
          </p>
        </div>
        {canModify && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('accounts.card.actionsFor', { name: account.name })}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => update.mutate({ id: account.id, isArchived: !account.isArchived })}
              >
                {account.isArchived ? (
                  <ArchiveRestore aria-hidden="true" />
                ) : (
                  <Archive aria-hidden="true" />
                )}
                {account.isArchived
                  ? t('accounts.card.reactivate')
                  : t('accounts.card.makeInactive')}
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onSelect={() => setConfirmOpen(true)}>
                <Trash2 aria-hidden="true" /> {t('accounts.card.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div>
        <p className="text-xs text-muted-foreground">{t('accounts.card.openingBalance')}</p>
        <p className="tabular text-xl font-semibold">{formatMoney(account.openingBalance)}</p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{account.currency}</Badge>
        {account.visibility === 'PRIVATE' ? (
          <Badge variant="secondary">
            <Lock className="size-3" aria-hidden="true" /> {t('common.visibility.PRIVATE')}
          </Badge>
        ) : (
          <Badge variant="secondary">
            <Users className="size-3" aria-hidden="true" /> {t('common.visibility.SHARED')}
          </Badge>
        )}
        {account.isArchived && <Badge variant="outline">{t('accounts.card.inactive')}</Badge>}
        {account.isDemo && <DemoBadge />}
        <span className="ml-auto text-xs text-muted-foreground">
          {t('accounts.card.owner', { name: account.ownerName })}
        </span>
      </div>

      {update.isError && <Alert variant="error">{t('accounts.card.updateError')}</Alert>}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('accounts.delete.title', { name: account.name })}</DialogTitle>
            <DialogDescription>{t('accounts.delete.description')}</DialogDescription>
          </DialogHeader>
          {remove.isError && <Alert variant="error">{t('accounts.card.deleteError')}</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate(account.id, { onSuccess: () => setConfirmOpen(false) })}
            >
              {t('accounts.delete.confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
