import {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type TransactionDto,
  type TransactionStatus,
  type TransactionType,
} from '@finansii/shared';
import { Plus, ReceiptText, Search, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { AddTransactionDialog } from '@/features/transactions/add-transaction-dialog';
import { useTransactions, type TransactionFilters } from '@/features/transactions/queries';
import { formatIsoDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const TYPE_LABELS: Record<TransactionType, string> = {
  INCOME: 'Income',
  EXPENSE: 'Expense',
  TRANSFER: 'Transfer',
  REFUND: 'Refund',
  REVERSAL: 'Reversal',
};

const PAGE_SIZE = 25;

export function TransactionsPage() {
  const membership = useActiveMembership();
  const accounts = useAccounts(true);
  const [filters, setFilters] = useState<TransactionFilters>({
    page: 1,
    pageSize: PAGE_SIZE,
    sort: 'date',
    dir: 'desc',
  });
  const [search, setSearch] = useState('');
  const result = useTransactions(filters);
  const canWrite = membership !== null && membership.role !== 'VIEWER';

  const update = (patch: Partial<TransactionFilters>) =>
    setFilters((current) => ({ ...current, ...patch, page: 1 }));
  const hasFilters = Boolean(
    filters.accountId ||
    filters.from ||
    filters.to ||
    filters.type ||
    filters.status ||
    filters.currency ||
    filters.q,
  );
  const clear = () => {
    setSearch('');
    setFilters({ page: 1, pageSize: PAGE_SIZE, sort: 'date', dir: 'desc' });
  };

  const addButton = (
    <Button>
      <Plus aria-hidden="true" /> Add transaction
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Everything imported or entered, across all accounts you can see. Amounts keep the currency of their account."
        actions={
          <div className="flex gap-2">
            {canWrite && (
              <Button asChild variant="outline">
                <Link to="/imports">
                  <Upload aria-hidden="true" /> Import
                </Link>
              </Button>
            )}
            {canWrite && <AddTransactionDialog trigger={addButton} />}
          </div>
        }
      />

      <Card className="mb-4 gap-3 p-4">
        <form
          role="search"
          aria-label="Filter transactions"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: search.trim() || undefined });
          }}
        >
          <div className="relative sm:col-span-2">
            <label htmlFor="tx-search" className="sr-only">
              Search description
            </label>
            <Search
              className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="tx-search"
              className="pl-8"
              placeholder="Search description or counterparty"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="f-account" className="sr-only">
              Account
            </label>
            <Select
              id="f-account"
              value={filters.accountId ?? ''}
              onChange={(event) => update({ accountId: event.target.value || undefined })}
            >
              <option value="">All accounts</option>
              {accounts.data?.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-type" className="sr-only">
              Type
            </label>
            <Select
              id="f-type"
              value={filters.type ?? ''}
              onChange={(event) =>
                update({ type: (event.target.value || undefined) as TransactionType | undefined })
              }
            >
              <option value="">All types</option>
              {TRANSACTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-status" className="sr-only">
              Status
            </label>
            <Select
              id="f-status"
              value={filters.status ?? ''}
              onChange={(event) =>
                update({
                  status: (event.target.value || undefined) as TransactionStatus | undefined,
                })
              }
            >
              <option value="">Any status</option>
              {TRANSACTION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status.charAt(0) + status.slice(1).toLowerCase()}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-from" className="sr-only">
              From date
            </label>
            <Input
              id="f-from"
              type="date"
              aria-label="From date"
              value={filters.from ?? ''}
              onChange={(event) => update({ from: event.target.value || undefined })}
            />
          </div>
          <div>
            <label htmlFor="f-to" className="sr-only">
              To date
            </label>
            <Input
              id="f-to"
              type="date"
              aria-label="To date"
              value={filters.to ?? ''}
              onChange={(event) => update({ to: event.target.value || undefined })}
            />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="secondary">
              Search
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={clear}>
                <X aria-hidden="true" /> Clear filters
              </Button>
            )}
          </div>
        </form>
      </Card>

      {result.isPending && <LoadingRows rows={5} />}
      {result.isError && (
        <ErrorState
          message="Transactions could not be loaded."
          onRetry={() => void result.refetch()}
        />
      )}
      {result.data && result.data.total === 0 && (
        <EmptyState
          icon={ReceiptText}
          title={hasFilters ? 'No transactions match these filters' : 'No transactions yet'}
          description={
            hasFilters
              ? 'Try widening the date range or clearing filters.'
              : 'Import a bank statement or add a transaction manually.'
          }
          action={
            hasFilters ? (
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            ) : canWrite ? (
              <Button asChild>
                <Link to="/imports">Import a statement</Link>
              </Button>
            ) : undefined
          }
        />
      )}
      {result.data && result.data.total > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">Transactions</caption>
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Description
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Account
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {result.data.data.map((tx) => (
                  <TransactionRow key={tx.id} tx={tx} />
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={result.data.page}
            pageSize={result.data.pageSize}
            total={result.data.total}
            label="transactions"
            onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
          />
        </>
      )}
    </>
  );
}

function TransactionRow({ tx }: { tx: TransactionDto }) {
  const positive = !tx.amount.amount.startsWith('-');
  return (
    <tr className="align-top">
      <td className="px-3 py-2 whitespace-nowrap">{formatIsoDate(tx.transactionDate)}</td>
      <td className="max-w-[22rem] px-3 py-2">
        <p className="truncate font-medium" title={tx.originalDescription}>
          {tx.description}
        </p>
        <p className="text-xs text-muted-foreground">
          {tx.counterpartyName ? `${tx.counterpartyName} · ` : ''}
          {tx.source === 'IMPORT' ? 'Imported' : 'Manual'}
        </p>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{tx.accountName}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        <div className="flex flex-wrap gap-1">
          <Badge variant="secondary">{TYPE_LABELS[tx.type]}</Badge>
          {tx.status !== 'COMPLETED' && (
            <Badge variant="demo">{tx.status === 'PENDING' ? 'Pending' : 'Cancelled'}</Badge>
          )}
        </div>
      </td>
      <td
        className={cn(
          'tabular px-3 py-2 text-right font-medium whitespace-nowrap',
          positive && 'text-success',
        )}
      >
        {formatMoney(tx.amount)}
      </td>
    </tr>
  );
}
