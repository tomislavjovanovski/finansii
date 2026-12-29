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
import { AccountFormDialog, ACCOUNT_TYPE_LABELS } from '@/features/accounts/account-form-dialog';
import { useAccounts, useDeleteAccount, useUpdateAccount } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { formatMoney } from '@/lib/format';

export function AccountsPage() {
  const membership = useActiveMembership();
  const [showArchived, setShowArchived] = useState(false);
  const accounts = useAccounts(showArchived);
  const canCreate = membership !== null && membership.role !== 'VIEWER';

  const addButton = (
    <Button>
      <Plus aria-hidden="true" /> Add account
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Bank Accounts"
        description="Accounts, cards and cash across all your banks. Balances will appear once transactions are imported."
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
          Show inactive accounts
        </label>
      </div>

      {accounts.isPending && <LoadingRows />}
      {accounts.isError && (
        <ErrorState
          message="Accounts could not be loaded."
          onRetry={() => void accounts.refetch()}
        />
      )}
      {accounts.data?.length === 0 && (
        <EmptyState
          icon={Landmark}
          title="No accounts yet"
          description={
            canCreate
              ? 'Add your first bank account, card or cash wallet to start building your household picture.'
              : 'Nobody has added an account to this household yet.'
          }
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
            {account.bank.name} · {ACCOUNT_TYPE_LABELS[account.type]}
            {account.ibanLast4 && ` · …${account.ibanLast4}`}
          </p>
        </div>
        {canModify && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${account.name}`}>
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
                {account.isArchived ? 'Reactivate' : 'Make inactive'}
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onSelect={() => setConfirmOpen(true)}>
                <Trash2 aria-hidden="true" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div>
        <p className="text-xs text-muted-foreground">Opening balance</p>
        <p className="tabular text-xl font-semibold">{formatMoney(account.openingBalance)}</p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{account.currency}</Badge>
        {account.visibility === 'PRIVATE' ? (
          <Badge variant="secondary">
            <Lock className="size-3" aria-hidden="true" /> Private
          </Badge>
        ) : (
          <Badge variant="secondary">
            <Users className="size-3" aria-hidden="true" /> Shared
          </Badge>
        )}
        {account.isArchived && <Badge variant="outline">Inactive</Badge>}
        {account.isDemo && <DemoBadge />}
        <span className="ml-auto text-xs text-muted-foreground">Owner: {account.ownerName}</span>
      </div>

      {update.isError && <Alert variant="error">The account could not be updated.</Alert>}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{account.name}”?</DialogTitle>
            <DialogDescription>
              The account disappears from lists. Its history is retained for audit purposes.
            </DialogDescription>
          </DialogHeader>
          {remove.isError && <Alert variant="error">The account could not be deleted.</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate(account.id, { onSuccess: () => setConfirmOpen(false) })}
            >
              Delete account
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
