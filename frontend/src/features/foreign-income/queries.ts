import type {
  CreateForeignIncomeSourceInput,
  ForeignConversionDto,
  ForeignIncomeSourceDto,
  MarkForeignConversionInput,
  UpdateForeignIncomeSourceInput,
} from '@finansii/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

/** Declared income changes reports and the transaction list, so they refresh together. */
function useRefresh() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return () =>
    Promise.all(
      ['foreign-income', 'analytics', 'transactions'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key, householdId] }),
      ),
    );
}

export function useForeignIncomeSources() {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['foreign-income', householdId, 'sources'],
    queryFn: async () =>
      (await api<{ data: ForeignIncomeSourceDto[] }>('/foreign-income/sources')).data,
  });
}

export function useCreateSource() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: CreateForeignIncomeSourceInput) =>
      api<ForeignIncomeSourceDto>('/foreign-income/sources', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useUpdateSource() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateForeignIncomeSourceInput & { id: string }) =>
      api<ForeignIncomeSourceDto>(`/foreign-income/sources/${id}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: refresh,
  });
}

export function useDeleteSource() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/foreign-income/sources/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useSetMonth() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, month, amount }: { id: string; month: string; amount: string }) =>
      api<ForeignIncomeSourceDto>(`/foreign-income/sources/${id}/months/${month}`, {
        method: 'PUT',
        body: { amount },
      }),
    onSuccess: refresh,
  });
}

export function useClearMonth() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, month }: { id: string; month: string }) =>
      api<ForeignIncomeSourceDto>(`/foreign-income/sources/${id}/months/${month}`, {
        method: 'DELETE',
      }),
    onSuccess: refresh,
  });
}

export function useMarkConversion() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: MarkForeignConversionInput) =>
      api<ForeignConversionDto>('/foreign-income/conversions', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useClearConversion() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (transactionId: string) =>
      api<void>(`/foreign-income/conversions/${transactionId}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}
