import {
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type TransactionDto,
  type TransactionStatus,
  type TransactionType,
} from '@finansii/shared';
import { Plus, ReceiptText, Search, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { Disclosure } from '@/components/ui/disclosure';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { CategorySelect } from '@/features/categorization/category-select';
import {
  useCategories,
  useConfirmTransfer,
  useDismissTransfer,
  useTransfers,
} from '@/features/categorization/queries';
import { InlineCategorize } from '@/features/categorization/inline-categorize';
import { ReviewGroups } from '@/features/categorization/review-groups';
import { SetCategoryDialog } from '@/features/categorization/set-category-dialog';
import { TransfersPanel } from '@/features/categorization/transfers-panel';
import { ForeignConversionControl } from '@/features/foreign-income/conversion-control';
import { AddTransactionDialog } from '@/features/transactions/add-transaction-dialog';
import { useTransactions, type TransactionFilters } from '@/features/transactions/queries';
import { useI18n } from '@/i18n/provider';
import { formatAmount, formatIsoDate, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

export function TransactionsPage() {
  const { t } = useI18n();
  const membership = useActiveMembership();
  const accounts = useAccounts(true);
  const categories = useCategories();
  const [params] = useSearchParams();
  const reviewCount = useTransactions({ page: 1, pageSize: 1, needsReview: true }).data?.total;
  const suggestedTransfers = useTransfers('SUGGESTED', 1).data?.total;
  // Links from other pages (`?view=review`) simply start with the "needs review" filter switched on.
  const [filters, setFilters] = useState<TransactionFilters>({
    page: 1,
    pageSize: PAGE_SIZE,
    sort: 'date',
    dir: 'desc',
    ...(params.get('view') === 'review' ? { needsReview: true } : {}),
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
    filters.categoryId ||
    filters.needsReview ||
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

      {(canWrite || (reviewCount ?? 0) > 0 || (suggestedTransfers ?? 0) > 0) && (
        <section aria-label={t('txview.attention')} className="mb-5 flex flex-col gap-2">
          {(reviewCount ?? 0) > 0 && (
            <Disclosure
              title={t('txview.mapGroups')}
              count={reviewCount}
              defaultOpen={params.get('view') === 'review'}
            >
              <ReviewGroups canWrite={canWrite} />
            </Disclosure>
          )}
          <Disclosure
            title={t('txview.transfers')}
            count={suggestedTransfers}
            defaultOpen={params.get('view') === 'transfers'}
          >
            <TransfersPanel canWrite={canWrite} />
          </Disclosure>
        </section>
      )}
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
                update({
                  type: (event.target.value || undefined) as TransactionType | undefined,
                })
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
            <label htmlFor="f-category" className="sr-only">
              {t('txcat.filter.category')}
            </label>
            <CategorySelect
              id="f-category"
              categories={categories.data ?? []}
              noneLabel={t('txcat.filter.allCategories')}
              value={filters.categoryId ?? ''}
              onChange={(event) => update({ categoryId: event.target.value || undefined })}
            />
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
            <Button
              type="button"
              variant={filters.needsReview ? 'default' : 'outline'}
              aria-pressed={Boolean(filters.needsReview)}
              onClick={() => update({ needsReview: filters.needsReview ? undefined : true })}
            >
              {t('txview.review')}
              {(reviewCount ?? 0) > 0 ? ` (${reviewCount})` : ''}
            </Button>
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

      {filters.needsReview && (
        <p className="mb-4 max-w-2xl text-sm text-muted-foreground">{t('txview.reviewHint')}</p>
      )}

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
                    {t('txcat.table.category')}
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
                  <TransactionRow key={tx.id} tx={tx} canWrite={canWrite} />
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

function TransactionRow({ tx, canWrite }: { tx: TransactionDto; canWrite: boolean }) {
  const { t } = useI18n();
  const positive = !tx.amount.amount.startsWith('-');
  return (
    <tr className="align-top">
      <td className="px-3 py-2 whitespace-nowrap">{formatIsoDate(tx.transactionDate)}</td>
      <td className="max-w-[14rem] px-3 py-2">
        <p className="truncate font-medium" title={tx.originalDescription}>
          {tx.description}
        </p>
        <p className="text-xs text-muted-foreground">
          {tx.counterpartyName ? `${tx.counterpartyName} · ` : ''}
          {t(`transactions.source.${tx.source === 'IMPORT' ? 'IMPORT' : 'MANUAL'}`)}
        </p>
        {canWrite ? (
          <ForeignConversionControl tx={tx} />
        ) : (
          tx.foreignConversion && (
            <p className="text-xs text-muted-foreground">
              {t('foreignIncome.convertedFrom', {
                amount: formatAmount(tx.foreignConversion.amount, tx.foreignConversion.currency),
                name: tx.foreignConversion.sourceName,
              })}
            </p>
          )
        )}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{tx.accountName}</td>
      <td className="px-3 py-2">
        <CategoryCell tx={tx} canWrite={canWrite} />
      </td>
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

/** The category of a transaction, why it was chosen, and (for people who may edit) a way to change it. */
function CategoryCell({ tx, canWrite }: { tx: TransactionDto; canWrite: boolean }) {
  const { t, categoryName } = useI18n();

  if (tx.type === 'TRANSFER') {
    return (
      <span className="text-xs text-muted-foreground">
        {tx.transfer ? t(`txcat.transfer.${tx.transfer.status}`) : t('txcat.transfer.CONFIRMED')}
      </span>
    );
  }

  const label = tx.category
    ? `${tx.category.parentName ? `${categoryName(tx.category.parentName)} › ` : ''}${categoryName(tx.category.name)}`
    : null;
  const lowConfidence =
    tx.categorySource !== 'MANUAL' &&
    (tx.categorySource === 'UNCATEGORIZED' || (tx.categoryConfidence ?? 0) < 70);

  const body = (
    <span className="flex flex-col items-start gap-0.5 text-left">
      {label ? (
        <span className="font-medium" title={tx.categoryExplanation ?? undefined}>
          {label}
        </span>
      ) : (
        <span className="text-muted-foreground">{t('txcat.uncategorized')}</span>
      )}
      <span className="flex flex-wrap gap-1">
        {tx.categorySource !== 'UNCATEGORIZED' && (
          <Badge variant="secondary" className="px-1.5 py-0 text-[0.65rem]">
            {t(`txcat.source.${tx.categorySource}`)}
          </Badge>
        )}
        {lowConfidence && (
          <Badge variant="demo" className="px-1.5 py-0 text-[0.65rem]">
            {t('txcat.review')}
          </Badge>
        )}
        {tx.transfer?.status === 'SUGGESTED' && (
          <Badge variant="demo" className="px-1.5 py-0 text-[0.65rem]">
            {t('txcat.transfer.SUGGESTED')}
          </Badge>
        )}
      </span>
    </span>
  );

  if (!canWrite) return body;
  if (tx.transfer?.status === 'SUGGESTED') {
    return (
      <div className="flex flex-col gap-1.5">
        {body}
        <SuggestedTransferActions id={tx.transfer.id} />
      </div>
    );
  }
  if (tx.categorySource === 'UNCATEGORIZED') return <InlineCategorize tx={tx} />;
  return (
    <SetCategoryDialog
      tx={tx}
      trigger={
        <button
          type="button"
          className="rounded-md p-1 -m-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t('txcat.change.aria', { description: tx.description })}
        >
          {body}
        </button>
      }
    />
  );
}

/** Confirm or reject a suggested transfer without leaving the list. */
function SuggestedTransferActions({ id }: { id: string }) {
  const { t } = useI18n();
  const confirm = useConfirmTransfer();
  const dismiss = useDismissTransfer();
  const busy = confirm.isPending || dismiss.isPending;
  return (
    <span className="flex gap-1.5">
      <Button
        size="sm"
        className="h-7 px-2 text-xs"
        disabled={busy}
        onClick={() => confirm.mutate(id)}
      >
        {t('transfers.confirm')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        disabled={busy}
        onClick={() => dismiss.mutate(id)}
      >
        {t('transfers.reject')}
      </Button>
    </span>
  );
}
