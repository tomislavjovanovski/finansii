import type { MeDto } from '@finansii/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { LanguageProvider } from '@/i18n/provider';
import { ThemeProvider } from '@/lib/theme';

export function renderWithProviders(
  ui: ReactElement,
  options: { route?: string; queryClient?: QueryClient } = {},
) {
  const queryClient =
    options.queryClient ??
    new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return {
    queryClient,
    ...render(
      <LanguageProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={[options.route ?? '/']}>{ui}</MemoryRouter>
          </QueryClientProvider>
        </ThemeProvider>
      </LanguageProvider>,
    ),
  };
}

export const demoMe = (overrides: Partial<MeDto> = {}): MeDto => ({
  user: { id: 'u1', email: 'ana@example.test', displayName: 'Ana Test' },
  memberships: [
    {
      memberId: 'm1',
      role: 'OWNER',
      household: { id: 'h1', name: 'Test Household', baseCurrency: 'MKD', isDemo: false },
    },
  ],
  activeHouseholdId: 'h1',
  csrfToken: 'csrf-token',
  ...overrides,
});

/** Like {@link mockFetch}, but `/auth/me` always returns a signed-in user so page tests need not care. */
export function mockAppFetch(handler: Handler, me: MeDto = demoMe()) {
  return mockFetch((url, init) => (url.endsWith('/auth/me') ? { body: me } : handler(url, init)));
}

type Handler = (url: string, init?: RequestInit) => { status?: number; body?: unknown } | undefined;

/** Replaces global fetch with a router. Unmatched requests fail the test loudly. */
export function mockFetch(handler: Handler) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(init ? { url, init } : { url });
    const result = handler(url, init);
    if (!result)
      return Promise.reject(new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`));
    const status = result.status ?? 200;
    return Promise.resolve(
      new Response(
        status === 204 || result.body === undefined ? null : JSON.stringify(result.body),
        {
          status,
          headers: {
            'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
          },
        },
      ),
    );
  });
  vi.stubGlobal('fetch', fn);
  return { fn, calls };
}
