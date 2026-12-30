import type {
  ApplyGroupInput,
  ApplyGroupResultDto,
  ApplyRulesResultDto,
  BuiltinRuleDto,
  CategoryDto,
  CreateCategoryInput,
  CreateMerchantInput,
  CreateRuleInput,
  DetectTransfersResultDto,
  MerchantDto,
  MerchantSuggestionDto,
  Paginated,
  PreviewRuleInput,
  ReviewGroupDto,
  RuleDto,
  RulePreviewDto,
  SetCategoryInput,
  SetCategoryResultDto,
  TransferDto,
  UpdateCategoryInput,
  UpdateMerchantInput,
  UpdateRuleInput,
} from '@finansii/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

/** Categorization touches categories, rules, transactions and transfers together, so refresh them as a set. */
function useRefreshAll() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return () =>
    Promise.all(
      ['categories', 'merchants', 'rules', 'transactions', 'transfers', 'analytics'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key, householdId] }),
      ),
    );
}

// ---- categories -----------------------------------------------------------------------------------

export function useCategories() {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['categories', householdId],
    queryFn: async () => (await api<{ data: CategoryDto[] }>('/categories')).data,
  });
}

export function useCreateCategory() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: CreateCategoryInput) =>
      api<CategoryDto>('/categories', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useUpdateCategory() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateCategoryInput & { id: string }) =>
      api<CategoryDto>(`/categories/${id}`, { method: 'PATCH', body: input }),
    onSuccess: refresh,
  });
}

export function useDeleteCategory() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, reassignTo }: { id: string; reassignTo?: string | undefined }) =>
      api<void>(`/categories/${id}${reassignTo ? `?reassignTo=${reassignTo}` : ''}`, {
        method: 'DELETE',
      }),
    onSuccess: refresh,
  });
}

// ---- merchants ------------------------------------------------------------------------------------

export function useMerchants() {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['merchants', householdId],
    queryFn: async () => (await api<{ data: MerchantDto[] }>('/merchants')).data,
  });
}

export function useMerchantSuggestions(enabled: boolean) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['merchants', householdId, 'suggestions'],
    queryFn: async () =>
      (await api<{ data: MerchantSuggestionDto[] }>('/merchants/suggestions')).data,
    enabled,
  });
}

export function useCreateMerchant() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: CreateMerchantInput) =>
      api<MerchantDto>('/merchants', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useUpdateMerchant() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateMerchantInput & { id: string }) =>
      api<MerchantDto>(`/merchants/${id}`, { method: 'PATCH', body: input }),
    onSuccess: refresh,
  });
}

export function useDeleteMerchant() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/merchants/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useAddAlias() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, alias }: { id: string; alias: string }) =>
      api<MerchantDto>(`/merchants/${id}/aliases`, { method: 'POST', body: { alias } }),
    onSuccess: refresh,
  });
}

export function useRemoveAlias() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, aliasId }: { id: string; aliasId: string }) =>
      api<void>(`/merchants/${id}/aliases/${aliasId}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

// ---- rules ----------------------------------------------------------------------------------------

export function useRules() {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['rules', householdId],
    queryFn: async () => (await api<{ data: RuleDto[] }>('/rules')).data,
  });
}

/** Read-only: the keyword groups the app applies out of the box. */
export function useBuiltinRules() {
  return useQuery({
    queryKey: ['rules', 'builtin'],
    queryFn: async () => (await api<{ data: BuiltinRuleDto[] }>('/rules/builtin')).data,
    staleTime: Infinity,
  });
}

export function useCreateRule() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: CreateRuleInput) => api<RuleDto>('/rules', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useUpdateRule() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateRuleInput & { id: string }) =>
      api<RuleDto>(`/rules/${id}`, { method: 'PATCH', body: input }),
    onSuccess: refresh,
  });
}

export function useDeleteRule() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/rules/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

/** A dry run: nothing is changed; it is a mutation only because it is a POST with a body. */
export function usePreviewRule() {
  return useMutation({
    mutationFn: (input: PreviewRuleInput) =>
      api<RulePreviewDto>('/rules/preview', { method: 'POST', body: input }),
  });
}

export function useApplyRules() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: { scope: 'uncategorized' | 'automatic' }) =>
      api<ApplyRulesResultDto>('/rules/apply', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

// ---- manual correction ----------------------------------------------------------------------------

export function useSetCategory() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, ...input }: SetCategoryInput & { id: string }) =>
      api<SetCategoryResultDto>(`/transactions/${id}/category`, { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

// ---- review groups --------------------------------------------------------------------------------

export function useReviewGroups(enabled = true) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['categorization', householdId, 'groups'],
    queryFn: async () => (await api<{ data: ReviewGroupDto[] }>('/categorization/groups')).data,
    enabled,
  });
}

/** Maps a whole group to a category and teaches a rule, so similar transactions follow. */
export function useApplyGroup() {
  const refresh = useRefreshAll();
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return useMutation({
    mutationFn: (input: ApplyGroupInput) =>
      api<ApplyGroupResultDto>('/categorization/groups/apply', { method: 'POST', body: input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['categorization', householdId] });
      await refresh();
    },
  });
}

/** Applies one rule to the existing transactions it now wins. */
export function useApplyRule() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: string) =>
      api<ApplyRulesResultDto>(`/rules/${id}/apply`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
}

// ---- transfers ------------------------------------------------------------------------------------

export function useTransfers(status: 'SUGGESTED' | 'CONFIRMED' | undefined, page: number) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['transfers', householdId, status ?? 'all', page],
    queryFn: () =>
      api<Paginated<TransferDto>>(
        `/transfers?page=${page}&pageSize=25${status ? `&status=${status}` : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useDetectTransfers() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: () =>
      api<DetectTransfersResultDto>('/transfers/detect', { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
}

export function useConfirmTransfer() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: string) =>
      api<TransferDto>(`/transfers/${id}/confirm`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
}

/** Rejects a suggestion, or unlinks a confirmed transfer. */
export function useDismissTransfer() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/transfers/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}
