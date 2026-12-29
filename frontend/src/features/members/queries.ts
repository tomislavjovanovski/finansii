import type {
  AssignableRole,
  CreatedInvitationDto,
  InvitationDto,
  InviteMemberInput,
  MemberDto,
} from '@finansii/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMe } from '@/features/auth/queries';
import { api } from '@/lib/api';

function useHouseholdId(): string {
  const { data: me } = useMe();
  return me?.activeHouseholdId ?? 'none';
}

export function useMembers() {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['members', householdId],
    queryFn: async () => (await api<{ data: MemberDto[] }>('/members')).data,
  });
}

export function useInvitations(enabled: boolean) {
  const householdId = useHouseholdId();
  return useQuery({
    queryKey: ['invitations', householdId],
    queryFn: async () => (await api<{ data: InvitationDto[] }>('/members/invitations')).data,
    enabled,
  });
}

function useRefreshMembers() {
  const queryClient = useQueryClient();
  const householdId = useHouseholdId();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['members', householdId] }),
      queryClient.invalidateQueries({ queryKey: ['invitations', householdId] }),
    ]);
  };
}

export function useInviteMember() {
  const refresh = useRefreshMembers();
  return useMutation({
    mutationFn: (input: InviteMemberInput) =>
      api<CreatedInvitationDto>('/members/invitations', { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useRevokeInvitation() {
  const refresh = useRefreshMembers();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/members/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useChangeRole() {
  const refresh = useRefreshMembers();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: AssignableRole }) =>
      api<MemberDto>(`/members/${id}`, { method: 'PATCH', body: { role } }),
    onSuccess: refresh,
  });
}

export function useRemoveMember() {
  const refresh = useRefreshMembers();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/members/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}
