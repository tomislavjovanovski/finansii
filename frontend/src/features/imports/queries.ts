import type {
  ImportBatchDto,
  ImportMapping,
  ImportResolution,
  ImportRowDecision,
  ImportRowDto,
  Paginated,
  ParserInfoDto,
} from '@finansii/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

export function useParsers() {
  return useQuery({
    queryKey: ['import-parsers'],
    queryFn: async () => (await api<{ data: ParserInfoDto[] }>('/imports/formats')).data,
    staleTime: 10 * 60_000,
  });
}

export function useImportHistory(page: number, accountId?: string) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['imports', householdId, 'history', { page, accountId }],
    queryFn: () =>
      api<Paginated<ImportBatchDto>>(
        `/imports?page=${page}&pageSize=15${accountId ? `&accountId=${accountId}` : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useImportBatch(id: string) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['imports', householdId, 'batch', id],
    queryFn: () => api<ImportBatchDto>(`/imports/${id}`),
  });
}

export function useImportRows(id: string, decision: ImportRowDecision | undefined, page: number) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['imports', householdId, 'rows', id, { decision, page }],
    queryFn: () =>
      api<Paginated<ImportRowDto>>(
        `/imports/${id}/rows?page=${page}&pageSize=50${decision ? `&decision=${decision}` : ''}`,
      ),
    placeholderData: keepPreviousData,
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['imports', householdId] }),
      queryClient.invalidateQueries({ queryKey: ['transactions', householdId] }),
      queryClient.invalidateQueries({ queryKey: ['analytics', householdId] }),
    ]);
  };
}

export function useUploadImport() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ accountId, file }: { accountId: string; file: File }) =>
      api<ImportBatchDto>(
        `/imports?accountId=${encodeURIComponent(accountId)}&filename=${encodeURIComponent(file.name)}`,
        { method: 'POST', file },
      ),
    onSuccess: refresh,
  });
}

export function useSetMapping(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (mapping: ImportMapping) =>
      api<ImportBatchDto>(`/imports/${id}/mapping`, { method: 'PATCH', body: mapping }),
    onSuccess: refresh,
  });
}

export function useResolveRow(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ rowId, resolution }: { rowId: string; resolution: ImportResolution }) =>
      api<ImportRowDto>(`/imports/${id}/rows/${rowId}`, { method: 'PATCH', body: { resolution } }),
    onSuccess: refresh,
  });
}

export function useCommitImport(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (confirmReimport: boolean) =>
      api<ImportBatchDto>(`/imports/${id}/commit`, { method: 'POST', body: { confirmReimport } }),
    onSuccess: refresh,
  });
}

export function useCancelImport(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => api<void>(`/imports/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}
