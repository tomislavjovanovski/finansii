import type {
  AnalyticsOverviewDto,
  AnalyticsQuery,
  ForeignIncomeResponseDto,
} from '@finansii/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

export type OverviewParams = Pick<AnalyticsQuery, 'scope' | 'from' | 'to'> &
  Partial<Pick<AnalyticsQuery, 'currency' | 'accountId'>>;

export function useOverview(params: OverviewParams) {
  const { data: me } = useMe();
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  return useQuery({
    // Transactions, categories and transfers change the figures, so they share the household key prefix.
    queryKey: ['analytics', me?.activeHouseholdId ?? 'none', params],
    queryFn: () => api<AnalyticsOverviewDto>(`/analytics/overview?${search.toString()}`),
    placeholderData: keepPreviousData,
  });
}

export function useForeignIncome(params: Pick<AnalyticsQuery, 'scope' | 'from' | 'to'>) {
  const { data: me } = useMe();
  const search = new URLSearchParams({ scope: params.scope, from: params.from, to: params.to });
  return useQuery({
    queryKey: ['analytics', me?.activeHouseholdId ?? 'none', 'foreign-income', params],
    queryFn: () => api<ForeignIncomeResponseDto>(`/analytics/foreign-income?${search.toString()}`),
    placeholderData: keepPreviousData,
  });
}
