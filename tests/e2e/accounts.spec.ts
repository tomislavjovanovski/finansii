import { expect, test } from '@playwright/test';
import { addAccount, newUserContext, register, signUpWithHousehold, uniqueEmail } from './helpers';

test.describe('bank accounts', () => {
  test('creates account metadata that persists across reloads', async ({ page }) => {
    await signUpWithHousehold(page, 'Elena');
    await page.goto('/accounts');
    await expect(page.getByText('No accounts yet')).toBeVisible();

    await addAccount(page, { name: 'Main checking', balance: '1250.50' });
    const card = page.getByRole('listitem').filter({ hasText: 'Main checking' });
    await expect(card).toContainText('NLB Banka');
    await expect(card).toContainText('1,250.50');
    await expect(card).toContainText('Shared');

    await page.reload();
    await expect(page.getByRole('listitem').filter({ hasText: 'Main checking' })).toBeVisible();
  });

  test('validates the form and rejects duplicate names', async ({ page }) => {
    await signUpWithHousehold(page, 'Filip');
    await page.goto('/accounts');
    await page.getByRole('button', { name: 'Add account' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Add account' }).click();
    await expect(dialog.getByText('Name is required')).toBeVisible();

    await dialog.getByLabel('Account name').fill('Savings');
    await dialog.getByLabel('Bank').selectOption({ label: 'NLB Banka' });
    await dialog.getByLabel('Opening balance').fill('10.123');
    await dialog.getByRole('button', { name: 'Add account' }).click();
    await expect(dialog.getByText(/at most 2 decimal places/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await addAccount(page, { name: 'Savings' });
    await page.getByRole('button', { name: 'Add account' }).first().click();
    const again = page.getByRole('dialog');
    await again.getByLabel('Account name').fill('savings');
    await again.getByLabel('Bank').selectOption({ label: 'NLB Banka' });
    await again.getByRole('button', { name: 'Add account' }).click();
    await expect(again.getByRole('alert')).toContainText('already exists');
  });

  test('deleting an account removes it from the list', async ({ page }) => {
    await signUpWithHousehold(page, 'Gordana');
    await addAccount(page, { name: 'Old card' });
    await page.getByRole('button', { name: 'Actions for Old card' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete account' }).click();
    await expect(page.getByText('No accounts yet')).toBeVisible();
  });
});

test.describe('household isolation and sharing', () => {
  test("another household's accounts are never visible", async ({ browser }) => {
    const a = await newUserContext(browser);
    const b = await newUserContext(browser);
    try {
      await signUpWithHousehold(a.page, 'Hristina');
      await addAccount(a.page, { name: 'Hristina secret account', balance: '999.00' });

      await signUpWithHousehold(b.page, 'Igor');
      await b.page.goto('/accounts');
      await expect(b.page.getByText('No accounts yet')).toBeVisible();
      await expect(b.page.getByText('Hristina secret account')).toHaveCount(0);
    } finally {
      await a.context.close();
      await b.context.close();
    }
  });

  test('invited members join the household; private accounts stay private; viewers are read-only', async ({
    browser,
  }) => {
    const owner = await newUserContext(browser);
    const viewer = await newUserContext(browser);
    try {
      await signUpWithHousehold(owner.page, 'Jovana', 'Jovanovi');
      await addAccount(owner.page, { name: 'Shared household account' });
      await addAccount(owner.page, { name: 'Jovana private account', visibility: 'PRIVATE' });

      const viewerEmail = uniqueEmail('viewer');
      await owner.page.goto('/members');
      await owner.page.getByRole('button', { name: 'Invite member' }).click();
      const invite = owner.page.getByRole('dialog');
      await invite.getByLabel('Email').fill(viewerEmail);
      await invite.getByLabel('Role').selectOption('VIEWER');
      await invite.getByRole('button', { name: 'Create invitation' }).click();
      const link = await invite.getByLabel('Invitation link').inputValue();
      expect(link).toContain('/register?invite=');
      await invite.getByRole('button', { name: 'Done' }).click();
      await expect(invite).toBeHidden();
      await expect(owner.page.getByRole('listitem').filter({ hasText: viewerEmail })).toBeVisible();

      // The invited person registers through the link and lands directly in the household.
      await register(viewer.page, {
        name: 'Kosta',
        email: viewerEmail,
        inviteLink: link.replace(/^https?:\/\/[^/]+/, ''),
      });
      await expect(viewer.page).toHaveURL('/');
      await expect(viewer.page.getByRole('button', { name: 'Household' })).toContainText(
        'Jovanovi',
      );

      await viewer.page.goto('/accounts');
      await expect(viewer.page.getByText('Shared household account')).toBeVisible();
      await expect(viewer.page.getByText('Jovana private account')).toHaveCount(0);
      await expect(viewer.page.getByRole('button', { name: 'Add account' })).toHaveCount(0);

      await viewer.page.goto('/members');
      await expect(viewer.page.getByRole('button', { name: 'Invite member' })).toHaveCount(0);

      // The owner sees both accounts but the viewer's role is displayed correctly
      await owner.page.reload();
      await expect(owner.page.getByRole('listitem').filter({ hasText: 'Kosta' })).toContainText(
        'Viewer',
      );
    } finally {
      await owner.context.close();
      await viewer.context.close();
    }
  });
});
