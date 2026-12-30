import type {
  CreateTransactionInput,
  ListTransactionsQuery,
  Paginated,
  TransactionDto,
} from '@finansii/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

export type TransactionFilters = Partial<
  Pick<
    ListTransactionsQuery,
    | 'accountId'
    | 'from'
    | 'to'
    | 'type'
    | 'status'
    | 'currency'
    | 'q'
    | 'sort'
    | 'dir'
    | 'categoryId'
    | 'merchantId'
    | 'needsReview'
    | 'uncategorized'
  >
> & { page: number; pageSize: number };

function toQueryString(filters: TransactionFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
}

export function useTransactions(filters: TransactionFilters) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['transactions', householdId, filters],
    queryFn: () => api<Paginated<TransactionDto>>(`/transactions?${toQueryString(filters)}`),
    placeholderData: keepPreviousData,
  });
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return useMutation({
    mutationFn: (input: CreateTransactionInput) =>
      api<TransactionDto>('/transactions', { method: 'POST', body: input }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['transactions', householdId] }),
        queryClient.invalidateQueries({ queryKey: ['analytics', householdId] }),
      ]),
  });
}
