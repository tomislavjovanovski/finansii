import { expect, test } from '@playwright/test';
import {
  PASSWORD,
  createHousehold,
  register,
  signOut,
  signUpWithHousehold,
  uniqueEmail,
} from './helpers';

test.describe('registration, login and household creation', () => {
  test('a new user registers, creates a household and reaches the dashboard', async ({ page }) => {
    const email = uniqueEmail('ana');
    await register(page, { name: 'Ana Petrovska', email });

    // Registered users without a household are sent to setup.
    await expect(page).toHaveURL(/\/setup$/);
    await createHousehold(page, 'Petrovski family');

    await expect(page.getByRole('heading', { name: 'Welcome, Ana' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Household' })).toContainText('Petrovski family');
    await expect(page.getByText('Demo data')).toHaveCount(0);
  });

  test('registration shows validation errors and rejects duplicate emails', async ({ page }) => {
    await page.goto('/register');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Name is required')).toBeVisible();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
    await expect(page.getByText(/at least 12 characters/i).last()).toBeVisible();

    const email = uniqueEmail('dup');
    await register(page, { name: 'First', email });
    await expect(page).toHaveURL(/\/setup$/);
    // The setup screen has no top bar; it offers its own sign-out.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await register(page, { name: 'Second', email });
    await expect(page.getByRole('alert')).toContainText('already exists');
  });

  test('logout ends the session, and login restores the household', async ({ page }) => {
    const { email } = await signUpWithHousehold(page, 'Bojan', 'Bojan home');
    await signOut(page);

    // The protected area is no longer reachable
    await page.goto('/accounts');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: 'Household' })).toContainText('Bojan home');
  });

  test('login rejects a wrong password with a generic message', async ({ page }) => {
    const { email } = await signUpWithHousehold(page, 'Cvete');
    await signOut(page);

    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('not-the-right-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('the session survives a reload and the cookie is HttpOnly with nothing stored in web storage', async ({
    page,
    context,
  }) => {
    await signUpWithHousehold(page, 'Darko');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome, Darko' })).toBeVisible();

    const cookies = await context.cookies();
    const session = cookies.find((cookie) => cookie.name.includes('finansii_sid'));
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe('Lax');

    const storage = await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    }));
    expect(storage.session).toEqual([]);
    // Only harmless display preferences (theme, language) may live in web storage; never a token.
    expect(storage.local.every((key) => ['finansii-theme', 'finansii-lang'].includes(key))).toBe(
      true,
    );
  });

  test('anonymous visitors are redirected to login for every module route', async ({ page }) => {
    for (const path of ['/', '/accounts', '/members', '/settings', '/transactions']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
  });
});
