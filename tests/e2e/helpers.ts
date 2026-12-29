import { expect, type Browser, type Page } from '@playwright/test';

export const PASSWORD = 'correct-horse-battery-staple';

let counter = 0;
export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@example.test`;
}

export async function register(
  page: Page,
  options: { name: string; email: string; inviteLink?: string },
) {
  await page.goto(options.inviteLink ?? '/register');
  await page.getByLabel('Your name').fill(options.name);
  await page.getByLabel('Email').fill(options.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}

export async function createHousehold(page: Page, name: string) {
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel('Household name').fill(name);
  await page.getByRole('button', { name: 'Create household' }).click();
  await expect(page).toHaveURL('/');
}

/** Registers a fresh user and creates a household; returns the credentials. */
export async function signUpWithHousehold(
  page: Page,
  label: string,
  household = `${label} household`,
) {
  const email = uniqueEmail(label.toLowerCase());
  await register(page, { name: label, email });
  await createHousehold(page, household);
  return { email, household };
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

export async function addAccount(
  page: Page,
  options: { name: string; balance?: string; visibility?: 'SHARED' | 'PRIVATE' },
) {
  await page.goto('/accounts');
  await page.getByRole('button', { name: 'Add account' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Account name').fill(options.name);
  await dialog.getByLabel('Bank').selectOption({ label: 'NLB Banka' });
  if (options.balance) await dialog.getByLabel('Opening balance').fill(options.balance);
  if (options.visibility)
    await dialog.getByLabel('Who can see this account').selectOption(options.visibility);
  await dialog.getByRole('button', { name: 'Add account' }).click();
  await expect(dialog).toBeHidden();
}

export async function newUserContext(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}
