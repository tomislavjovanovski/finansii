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
import { useI18n } from '@/i18n/provider';
import { formatIsoDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

export function TransactionsPage() {
  const { t } = useI18n();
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
      <Plus aria-hidden="true" /> {t('transactions.page.add')}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={t('transactions.page.title')}
        description={t('transactions.page.description')}
        actions={
          <div className="flex gap-2">
            {canWrite && (
              <Button asChild variant="outline">
                <Link to="/imports">
                  <Upload aria-hidden="true" /> {t('transactions.page.import')}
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
          aria-label={t('transactions.filters.label')}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: search.trim() || undefined });
          }}
        >
          <div className="relative sm:col-span-2">
            <label htmlFor="tx-search" className="sr-only">
              {t('transactions.filters.searchLabel')}
            </label>
            <Search
              className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="tx-search"
              className="pl-8"
              placeholder={t('transactions.filters.searchPlaceholder')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="f-account" className="sr-only">
              {t('transactions.filters.account')}
            </label>
            <Select
              id="f-account"
              value={filters.accountId ?? ''}
              onChange={(event) => update({ accountId: event.target.value || undefined })}
            >
              <option value="">{t('transactions.filters.allAccounts')}</option>
              {accounts.data?.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-type" className="sr-only">
              {t('transactions.filters.type')}
            </label>
            <Select
              id="f-type"
              value={filters.type ?? ''}
              onChange={(event) =>
                update({ type: (event.target.value || undefined) as TransactionType | undefined })
              }
            >
              <option value="">{t('transactions.filters.allTypes')}</option>
              {TRANSACTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`transactions.type.${type}`)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-status" className="sr-only">
              {t('transactions.filters.status')}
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
              <option value="">{t('transactions.filters.anyStatus')}</option>
              {TRANSACTION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`transactions.status.${status}`)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="f-from" className="sr-only">
              {t('transactions.filters.from')}
            </label>
            <Input
              id="f-from"
              type="date"
              aria-label={t('transactions.filters.from')}
              value={filters.from ?? ''}
              onChange={(event) => update({ from: event.target.value || undefined })}
            />
          </div>
          <div>
            <label htmlFor="f-to" className="sr-only">
              {t('transactions.filters.to')}
            </label>
            <Input
              id="f-to"
              type="date"
              aria-label={t('transactions.filters.to')}
              value={filters.to ?? ''}
              onChange={(event) => update({ to: event.target.value || undefined })}
            />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="secondary">
              {t('transactions.filters.search')}
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={clear}>
                <X aria-hidden="true" /> {t('transactions.filters.clear')}
              </Button>
            )}
          </div>
        </form>
      </Card>

      {result.isPending && <LoadingRows rows={5} />}
      {result.isError && (
        <ErrorState message={t('transactions.error.load')} onRetry={() => void result.refetch()} />
      )}
      {result.data && result.data.total === 0 && (
        <EmptyState
          icon={ReceiptText}
          title={hasFilters ? t('transactions.empty.filteredTitle') : t('transactions.empty.title')}
          description={
            hasFilters
              ? t('transactions.empty.filteredDescription')
              : t('transactions.empty.description')
          }
          action={
            hasFilters ? (
              <Button variant="outline" onClick={clear}>
                {t('transactions.filters.clear')}
              </Button>
            ) : canWrite ? (
              <Button asChild>
                <Link to="/imports">{t('transactions.empty.import')}</Link>
              </Button>
            ) : undefined
          }
        />
      )}
      {result.data && result.data.total > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">{t('transactions.table.caption')}</caption>
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('transactions.table.date')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('transactions.table.description')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('transactions.table.account')}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t('transactions.table.type')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    {t('transactions.table.amount')}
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
            label={t('transactions.page.paginationLabel')}
            onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
          />
        </>
      )}
    </>
  );
}

function TransactionRow({ tx }: { tx: TransactionDto }) {
  const { t } = useI18n();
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
          {t(`transactions.source.${tx.source === 'IMPORT' ? 'IMPORT' : 'MANUAL'}`)}
        </p>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{tx.accountName}</td>
      <td className="px-3 py-2 whitespace-nowrap">
        <div className="flex flex-wrap gap-1">
          <Badge variant="secondary">{t(`transactions.type.${tx.type}`)}</Badge>
          {tx.status !== 'COMPLETED' && (
            <Badge variant="demo">{t(`transactions.status.${tx.status}`)}</Badge>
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
