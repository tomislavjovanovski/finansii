import type { AccountDto, BankDto, CreateAccountInput, UpdateAccountInput } from '@finansii/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

/** Household-scoped caches are keyed by household id so a switch can never show stale data. */
function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

export function useBanks() {
  return useQuery({
    queryKey: ['banks'],
    queryFn: async () => (await api<{ data: BankDto[] }>('/banks')).data,
    staleTime: 10 * 60_000,
  });
}

export function useAccounts(includeArchived: boolean) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['accounts', householdId, { includeArchived }],
    queryFn: async () =>
      (await api<{ data: AccountDto[] }>(`/accounts?includeArchived=${includeArchived}`)).data,
  });
}

function useInvalidateAccounts() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return () => queryClient.invalidateQueries({ queryKey: ['accounts', householdId] });
}

export function useCreateAccount() {
  const invalidate = useInvalidateAccounts();
  return useMutation({
    mutationFn: (input: CreateAccountInput) =>
      api<AccountDto>('/accounts', { method: 'POST', body: input }),
    onSuccess: invalidate,
  });
}

export function useUpdateAccount() {
  const invalidate = useInvalidateAccounts();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateAccountInput & { id: string }) =>
      api<AccountDto>(`/accounts/${id}`, { method: 'PATCH', body: input }),
    onSuccess: invalidate,
  });
}

export function useDeleteAccount() {
  const invalidate = useInvalidateAccounts();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/accounts/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
