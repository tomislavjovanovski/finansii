import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppLayout } from '@/components/layout/app-layout';
import { NAV_ITEMS } from '@/components/layout/nav';
import { SidebarNav } from '@/components/layout/sidebar';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { AccountsPage } from '@/pages/accounts-page';
import { demoMe, mockFetch, renderWithProviders } from '@/test/utils';
import type { AccountDto } from '@finansii/shared';

afterEach(() => vi.unstubAllGlobals());

describe('SidebarNav', () => {
  it('lists all 13 modules and marks the active route', () => {
    renderWithProviders(<SidebarNav />, { route: '/accounts' });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getAllByRole('link')).toHaveLength(13);
    expect(NAV_ITEMS).toHaveLength(13);
    expect(within(nav).getByRole('link', { name: /Bank Accounts/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: /Dashboard/ })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('flags modules that are not built yet', () => {
    renderWithProviders(<SidebarNav />);
    expect(
      within(screen.getByRole('link', { name: /Categories & Merchants/ })).getByText('Soon'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Household Members/ })).queryByText('Soon'),
    ).toBeNull();
  });
});

describe('ThemeToggle', () => {
  it('applies and persists the chosen theme', async () => {
    renderWithProviders(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Change theme' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Dark/ }));

    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('finansii-theme')).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Change theme' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Light/ }));
    expect(document.documentElement).not.toHaveClass('dark');
  });
});

describe('AppLayout', () => {
  const routes = (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<p>Page body</p>} />
      </Route>
    </Routes>
  );

  it('shows the household, user menu and a demo-data badge for demo households', async () => {
    const me = demoMe();
    me.memberships[0]!.household.isDemo = true;
    mockFetch((url) => (url.endsWith('/auth/me') ? { body: me } : undefined));
    const { queryClient } = renderWithProviders(routes);
    queryClient.setQueryData(['me'], me);

    expect(await screen.findByText('Test Household')).toBeInTheDocument();
    expect(screen.getByText('Demo data')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'User menu' })).toBeInTheDocument();
    expect(screen.getByText('Page body')).toBeInTheDocument();
  });

  it('opens the navigation drawer on small screens', async () => {
    const me = demoMe();
    const { queryClient } = renderWithProviders(routes);
    queryClient.setQueryData(['me'], me);
    await userEvent.click(await screen.findByRole('button', { name: 'Open navigation' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('link')).toHaveLength(13);
  });
});

describe('AccountsPage', () => {
  const account: AccountDto = {
    id: 'a1',
    name: 'Main checking',
    type: 'CHECKING',
    currency: 'EUR',
    bank: { id: 'b1', code: 'NLB_MK', name: 'NLB Banka', country: 'MK' },
    ownerMemberId: 'm1',
    ownerName: 'Ana Test',
    ibanLast4: '1234',
    openingBalance: { amount: '1250.50', currency: 'EUR' },
    openingBalanceDate: null,
    visibility: 'PRIVATE',
    isArchived: false,
    isDemo: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  function renderPage(accountsResponse: { status?: number; body: unknown }) {
    mockFetch((url) => (url.includes('/accounts') ? accountsResponse : undefined));
    const view = renderWithProviders(<AccountsPage />);
    view.queryClient.setQueryData(['me'], demoMe());
    return view;
  }

  it('shows account metadata, exact balance, privacy and the demo label', async () => {
    renderPage({ body: { data: [account] } });
    expect(await screen.findByText('Main checking')).toBeInTheDocument();
    expect(screen.getByText(/NLB Banka · Checking account · …1234/)).toBeInTheDocument();
    expect(screen.getByText('€1,250.50')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('Demo data')).toBeInTheDocument();
  });

  it('shows an empty state with a call to action', async () => {
    renderPage({ body: { data: [] } });
    expect(await screen.findByText('No accounts yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add account/ }).length).toBeGreaterThan(0);
  });

  it('shows an error state with retry', async () => {
    renderPage({ status: 500, body: { code: 'INTERNAL_ERROR', title: 'Internal server error' } });
    expect(await screen.findByText('Accounts could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('hides the add button from read-only viewers', async () => {
    mockFetch((url) => (url.includes('/accounts') ? { body: { data: [] } } : undefined));
    const view = renderWithProviders(<AccountsPage />);
    const me = demoMe();
    me.memberships[0]!.role = 'VIEWER';
    view.queryClient.setQueryData(['me'], me);
    expect(await screen.findByText('No accounts yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add account/ })).toBeNull();
  });
});
