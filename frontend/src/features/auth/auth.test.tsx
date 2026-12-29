import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireAuth } from '@/features/auth/guards';
import { LoginPage } from '@/pages/login-page';
import { demoMe, mockFetch, renderWithProviders } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

describe('LoginPage', () => {
  it('validates fields on the client before calling the API', async () => {
    const { fn } = mockFetch(() => undefined);
    renderWithProviders(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('shows the server message when credentials are rejected', async () => {
    mockFetch((url) =>
      url.endsWith('/auth/login')
        ? {
            status: 401,
            body: {
              code: 'UNAUTHENTICATED',
              title: 'Unauthenticated',
              detail: 'Invalid email or password.',
            },
          }
        : undefined,
    );
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'ana@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
  });

  it('posts normalized credentials to the login endpoint', async () => {
    const { calls } = mockFetch((url) =>
      url.endsWith('/auth/login') ? { body: demoMe() } : undefined,
    );
    renderWithProviders(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email'), '  Ana@Example.test ');
    await userEvent.type(screen.getByLabelText('Password'), 'some-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({
      email: 'ana@example.test',
      password: 'some-password',
    });
  });
});

describe('RequireAuth', () => {
  it('redirects anonymous visitors to the login page', async () => {
    mockFetch((url) =>
      url.endsWith('/auth/me')
        ? { status: 401, body: { code: 'UNAUTHENTICATED', title: 'Unauthenticated' } }
        : undefined,
    );
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<p>Login screen</p>} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<p>Secret content</p>} />
        </Route>
      </Routes>,
    );
    expect(await screen.findByText('Login screen')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });

  it('renders protected content for a signed-in user', async () => {
    mockFetch((url) => (url.endsWith('/auth/me') ? { body: demoMe() } : undefined));
    renderWithProviders(
      <Routes>
        <Route element={<RequireAuth />}>
          <Route path="/" element={<p>Secret content</p>} />
        </Route>
      </Routes>,
    );
    expect(await screen.findByText('Secret content')).toBeInTheDocument();
  });
});
