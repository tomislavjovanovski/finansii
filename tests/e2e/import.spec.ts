import { expect, test, type Page } from '@playwright/test';
import writeXlsxFile from 'write-excel-file/node';
import { addAccount, signUpWithHousehold } from './helpers';

// Synthetic data only: nothing here comes from a real bank.
const HEADER = 'Date,Description,Amount,Currency,Reference';
const csv = (...rows: string[]) => Buffer.from([HEADER, ...rows].join('\n') + '\n', 'utf8');

const JANUARY = csv(
  '10.01.2026,LIDL SKOPJE,"-1.250,50",MKD,REF-1',
  '12.01.2026,SALARY JANUARY,"60.000,00",MKD,REF-2',
  '15.01.2026,KAM MARKET,"-320,00",MKD,REF-3',
  'not a date,BROKEN ROW,"-5,00",MKD,REF-4',
);

/** Playwright's selectOption needs a string label, so find the option by its text first. */
async function chooseAccount(page: Page, accountName: string) {
  const select = page.getByLabel('Bank account');
  const value = await select
    .locator('option', { hasText: accountName })
    .first()
    .getAttribute('value');
  await select.selectOption(value ?? '');
}

async function uploadStatement(page: Page, accountName: string, name: string, buffer: Buffer) {
  await page.goto('/imports');
  await chooseAccount(page, accountName);
  await page.locator('#import-file').setInputFiles({ name, mimeType: 'text/csv', buffer });
  await page.getByRole('button', { name: 'Upload and preview' }).click();
  await expect(page).toHaveURL(/\/imports\/[0-9a-f-]{36}$/);
}

const stat = (page: Page, label: string) =>
  page
    .getByRole('region', { name: 'Preview summary' })
    .getByText(label, { exact: true })
    .locator('xpath=following-sibling::p');

async function confirmImport(page: Page) {
  await page.getByRole('button', { name: 'Confirm and import' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
}

const summary = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator('xpath=following-sibling::dd');

test.describe('bank statement import', () => {
  test('imports a CSV through preview and confirmation, and shows it in transactions', async ({
    page,
  }) => {
    await signUpWithHousehold(page, 'Petar');
    await addAccount(page, { name: 'Main account' });
    await uploadStatement(page, 'Main account', 'january.csv', JANUARY);

    // Preview first: nothing is imported yet.
    await expect(page.getByText('Preview — nothing imported yet')).toBeVisible();
    await expect(stat(page, 'Transactions detected')).toHaveText('4');
    await expect(stat(page, 'Valid')).toHaveText('3');
    await expect(stat(page, 'Invalid')).toHaveText('1');
    await expect(stat(page, 'Potential duplicates')).toHaveText('0');
    await expect(page.getByText('"not a date" is not a recognised date.')).toBeVisible();
    await expect(page.getByRole('table').getByText('10.01.2026')).toBeVisible();

    await page.goto('/transactions');
    await expect(page.getByText('No transactions yet')).toBeVisible();
    await page.goBack();

    await confirmImport(page);
    await expect(summary(page, 'Imported')).toHaveText('3');
    await expect(summary(page, 'Invalid')).toHaveText('1');

    await page.getByRole('link', { name: 'View transactions' }).click();
    const table = page.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(4); // header + 3
    await expect(table).toContainText('LIDL SKOPJE');
    await expect(table).toContainText('10.01.2026');
    await expect(table).toContainText('1,250.50');
    await expect(table).toContainText('60,000.00');
    await expect(table).not.toContainText('BROKEN ROW');
  });

  test('importing the same file again never creates duplicates', async ({ page }) => {
    await signUpWithHousehold(page, 'Sanja');
    await addAccount(page, { name: 'Main account' });
    await uploadStatement(page, 'Main account', 'january.csv', JANUARY);
    await confirmImport(page);

    await uploadStatement(page, 'Main account', 'january-again.csv', JANUARY);
    await expect(page.getByText(/This exact file was already imported/)).toBeVisible();
    await expect(stat(page, 'Potential duplicates')).toHaveText('3');
    const confirm = page.getByRole('button', { name: 'Confirm and import' });
    await expect(confirm).toBeDisabled();
    await page.getByRole('checkbox').check();
    await confirmImport(page);
    await expect(summary(page, 'Imported')).toHaveText('0');
    await expect(summary(page, 'Skipped as duplicates')).toHaveText('3');

    await page.goto('/transactions');
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
  });

  test('overlapping exports add only the new rows', async ({ page }) => {
    await signUpWithHousehold(page, 'Tome');
    await addAccount(page, { name: 'Main account' });
    await uploadStatement(
      page,
      'Main account',
      'a.csv',
      csv('10.01.2026,LIDL,"-100,00",MKD,R1', '11.01.2026,KAM,"-50,00",MKD,R2'),
    );
    await confirmImport(page);

    await uploadStatement(
      page,
      'Main account',
      'b.csv',
      csv(
        '11.01.2026,KAM,"-50,00",MKD,R2',
        '12.01.2026,COFFEE,"-120,00",MKD,R3',
        '12.01.2026,COFFEE,"-120,00",MKD,R4',
      ),
    );
    await expect(stat(page, 'Potential duplicates')).toHaveText('1');
    await confirmImport(page);
    await expect(summary(page, 'Imported')).toHaveText('2');
    await expect(summary(page, 'Skipped as duplicates')).toHaveText('1');

    await page.goto('/transactions');
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(5); // header + 4 (two identical coffees kept)
  });

  test('uncertain matches need a decision before the import can be confirmed', async ({ page }) => {
    await signUpWithHousehold(page, 'Vesna');
    await addAccount(page, { name: 'Main account' });
    await uploadStatement(
      page,
      'Main account',
      'a.csv',
      csv('10.01.2026,LIDL,"-100,00",MKD,REF-1'),
    );
    await confirmImport(page);

    // The same bank reference now arrives with a different amount.
    await uploadStatement(
      page,
      'Main account',
      'b.csv',
      csv('10.01.2026,LIDL,"-110,00",MKD,REF-1'),
    );
    await expect(stat(page, 'Potential duplicates')).toHaveText('1');
    await expect(page.getByText(/1 row\(s\) need a decision/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm and import' })).toBeDisabled();
    await expect(
      page.getByText(/Same bank reference as a transaction you already have/),
    ).toBeVisible();

    await page.getByLabel('Decision for row 2').selectOption('SKIP');
    await expect(page.getByRole('button', { name: 'Confirm and import' })).toBeEnabled();
    await confirmImport(page);
    await expect(summary(page, 'Skipped by you')).toHaveText('1');
    await expect(summary(page, 'Imported')).toHaveText('0');

    await page.goto('/transactions');
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
  });

  test('an import can be cancelled before confirmation', async ({ page }) => {
    await signUpWithHousehold(page, 'Zora');
    await addAccount(page, { name: 'Main account' });
    await uploadStatement(page, 'Main account', 'a.csv', csv('10.01.2026,LIDL,"-100,00",MKD,R1'));
    await page.getByRole('button', { name: 'Cancel import' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel import' }).click();
    await expect(page).toHaveURL(/\/imports$/);

    await page.getByRole('tab', { name: 'Import history' }).click();
    await expect(page.getByRole('row', { name: /a\.csv/ })).toContainText('Cancelled');
    await page.goto('/transactions');
    await expect(page.getByText('No transactions yet')).toBeVisible();
  });

  test('reads Excel workbooks and records every upload in the import history', async ({ page }) => {
    await signUpWithHousehold(page, 'Ilija');
    await addAccount(page, { name: 'Main account' });

    const workbook = await writeXlsxFile(
      [
        ['Date', 'Description', 'Amount'].map((value) => ({ value })),
        [
          { value: new Date(Date.UTC(2026, 0, 20)), type: Date, format: 'dd/mm/yyyy' },
          { value: 'XLSX PURCHASE' },
          { value: -75.25, type: Number },
        ],
      ] as never,
      { sheet: 'Statement' },
    ).toBuffer();
    await page.goto('/imports');
    await chooseAccount(page, 'Main account');
    await page.locator('#import-file').setInputFiles({
      name: 'statement.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: workbook,
    });
    await page.getByRole('button', { name: 'Upload and preview' }).click();
    await expect(stat(page, 'Valid')).toHaveText('1');
    await confirmImport(page);

    await uploadStatement(
      page,
      'Main account',
      'second.csv',
      csv('21.01.2026,OTHER,"-5,00",MKD,R9'),
    );
    await page.goto('/imports?tab=history');
    const table = page.getByRole('table', { name: 'Import history' });
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table.getByRole('row', { name: /statement\.xlsx/ })).toContainText('Committed');
    await expect(table.getByRole('row', { name: /second\.csv/ })).toContainText(
      'Awaiting confirmation',
    );

    await page.goto('/transactions');
    await expect(page.getByRole('table')).toContainText('XLSX PURCHASE');
    await expect(page.getByRole('table')).toContainText('75.25');
  });

  test('rejects unsupported files with a clear message and recognises when columns must be mapped', async ({
    page,
  }) => {
    await signUpWithHousehold(page, 'Mila');
    await addAccount(page, { name: 'Main account' });

    await page.goto('/imports');
    await chooseAccount(page, 'Main account');
    await page.locator('#import-file').setInputFiles({
      name: 'statement.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4'),
    });
    await page.getByRole('button', { name: 'Upload and preview' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Only .csv, .xlsx and .xls files can be imported',
    );

    // Unrecognised headers: the user maps the columns, nothing is guessed.
    await page.locator('#import-file').setInputFiles({
      name: 'odd.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('A,B,C\n10.01.2026,LIDL,"-100,00"\n11.01.2026,SALARY,"500,00"\n'),
    });
    await page.getByRole('button', { name: 'Upload and preview' }).click();
    await expect(page.getByText('Tell us what each column means')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm and import' })).toBeDisabled();
    await page.getByLabel('Date', { exact: true }).selectOption({ label: 'A' });
    await page.getByLabel('Description', { exact: true }).selectOption({ label: 'B' });
    await page.getByLabel('Amount', { exact: true }).selectOption({ label: 'C' });
    await page.getByLabel('Decimal separator').selectOption(',');
    await page.getByRole('button', { name: 'Apply mapping and preview' }).click();
    await expect(stat(page, 'Valid')).toHaveText('2');
    await confirmImport(page);
  });
});
