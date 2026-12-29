import type { LoginInput, MeDto, RegisterInput } from '@finansii/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setCsrfToken } from '@/lib/api';

export const meKey = ['me'] as const;

export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async (): Promise<MeDto | null> => {
      try {
        const me = await api<MeDto>('/auth/me');
        setCsrfToken(me.csrfToken);
        return me;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setCsrfToken('');
          return null;
        }
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** Stores the fresh session state and drops every cache that belonged to a previous user/household. */
export function useSessionSetter() {
  const queryClient = useQueryClient();
  return (me: MeDto | null) => {
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== meKey[0] });
    setCsrfToken(me?.csrfToken ?? '');
    queryClient.setQueryData(meKey, me);
  };
}

export function useLogin() {
  const setSession = useSessionSetter();
  return useMutation({
    mutationFn: (input: LoginInput) => api<MeDto>('/auth/login', { method: 'POST', body: input }),
    onSuccess: setSession,
  });
}

export function useRegister() {
  const setSession = useSessionSetter();
  return useMutation({
    mutationFn: (input: RegisterInput) =>
      api<MeDto>('/auth/register', { method: 'POST', body: input }),
    onSuccess: setSession,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      setCsrfToken('');
      queryClient.clear();
      queryClient.setQueryData(meKey, null);
    },
  });
}

export function useSwitchHousehold() {
  const setSession = useSessionSetter();
  return useMutation({
    mutationFn: (householdId: string) =>
      api<MeDto>('/auth/active-household', { method: 'POST', body: { householdId } }),
    onSuccess: setSession,
  });
}

/** The caller's membership in the active household. */
export function useActiveMembership() {
  const { data: me } = useMe();
  return me?.memberships.find((m) => m.household.id === me.activeHouseholdId) ?? null;
}
