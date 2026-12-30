import { expect, test } from '@playwright/test';
import { signUpWithHousehold } from './helpers';

test.describe('application shell', () => {
  test('works on mobile: drawer navigation reaches modules and placeholders', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'mobile project only');
    await signUpWithHousehold(page, 'Lena');

    // Desktop sidebar is hidden; the hamburger opens the drawer.
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('dialog').getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveCount(13);
    await nav.getByRole('link', { name: /Bank Accounts/ }).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page
      .getByRole('dialog')
      .getByRole('link', { name: /Analytics/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible();
    await expect(page.getByText('This module is not built yet')).toBeVisible();

    // No horizontal overflow on a phone viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/shell-mobile.png', fullPage: true });
  });

  test('desktop: sidebar lists all modules and the theme toggle persists across reloads', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop project only');
    await signUpWithHousehold(page, 'Marko');

    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveCount(13);
    await expect(nav.getByRole('link', { name: /Dashboard/ })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await page.getByRole('button', { name: 'Change theme' }).click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeHidden();
    await page.screenshot({ path: 'test-results/dashboard-dark.png', fullPage: true });

    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.getByRole('button', { name: 'Change theme' }).click();
    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.getByRole('menuitemradio', { name: 'Light' })).toBeHidden();
    await page.screenshot({ path: 'test-results/dashboard-light.png', fullPage: true });
  });

  test('a new household sees real zeros on the dashboard, never invented figures', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop project only');
    await signUpWithHousehold(page, 'Nina');
    await expect(page.getByText('No income or expenses in this period.')).toBeVisible();
    // With no transactions every amount is exactly zero.
    const amounts = await page.getByText(/MKD\s[\d,]+\.\d\d/).allTextContents();
    expect(amounts.length).toBeGreaterThan(0);
    for (const amount of amounts) expect(amount).toMatch(/^MKD\s0\.00$/);
    await expect(page.getByText('Not available yet')).toHaveCount(0);
  });

  test('unknown routes show the not-found page inside the shell', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop project only');
    await signUpWithHousehold(page, 'Oliver');
    await page.goto('/definitely-not-a-page');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });
});
