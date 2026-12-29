import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, it } from 'vitest';
import { createTestApp, firstBankId, resetDatabase, signUp, type TestApp } from './helpers/testApp';

// TEMPORARY coverage probe on the user's real export (test DB only). Not committed.
let t: TestApp;
beforeAll(async () => {
  t = createTestApp();
  await resetDatabase(t.prisma);
});
afterAll(async () => {
  await resetDatabase(t.prisma);
  await t.close();
});

it('measures built-in categorization coverage on the real file', async () => {
  const owner = await signUp(t.app, { household: 'Coverage', name: 'Tester' });
  const bankId = await firstBankId(t.prisma);
  const acc = (await owner.client.post('/accounts', { name: 'Main', type: 'CHECKING', bankId, currency: 'MKD', visibility: 'SHARED' })).body.id as string;
  const up = await owner.client.upload(acc, 'RetTransactions.xls', readFileSync(process.env['REAL_XLS'] as string));
  await owner.client.post(`/imports/${up.body.id}/commit`, {});
  const rows = await t.prisma.$queryRawUnsafe<{ name: string | null; src: string; n: bigint; sum: string }[]>(
    `SELECT c.name, t."categorySource"::text src, count(*) n, sum(t.amount)::text sum
     FROM "Transaction" t LEFT JOIN "Category" c ON c.id = t."categoryId"
     WHERE t.type <> 'TRANSFER' GROUP BY c.name, t."categorySource" ORDER BY count(*) DESC`,
  );
  const total = rows.reduce((s, r) => s + Number(r.n), 0);
  const uncategorized = rows.filter((r) => r.src === 'UNCATEGORIZED').reduce((s, r) => s + Number(r.n), 0);
  const low = await t.prisma.$queryRawUnsafe<{ n: bigint }[]>(
    `SELECT count(*) n FROM "Transaction" WHERE "categoryConfidence" < 70 AND "categorySource" <> 'UNCATEGORIZED'`,
  );
  console.log(`TOTAL ${total} | categorized ${total - uncategorized} (${Math.round(((total - uncategorized) * 100) / total)}%) | uncategorized ${uncategorized} | low-confidence ${Number(low[0]?.n)}`);
  console.log('BY CATEGORY:');
  for (const r of rows) console.log(`  ${(r.name ?? '— none —').padEnd(20)} ${r.src.padEnd(14)} ${String(r.n).padStart(4)}  ${r.sum}`);
  const top = await t.prisma.$queryRawUnsafe<{ d: string; n: bigint }[]>(
    `SELECT regexp_replace(upper(description), '\\s+', ' ', 'g') d, count(*) n FROM "Transaction"
     WHERE "categorySource" = 'UNCATEGORIZED' AND type <> 'TRANSFER' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
  );
  console.log('TOP UNCATEGORIZED DESCRIPTIONS (what the pack misses):');
  for (const r of top) console.log(`  ${String(r.n).padStart(3)} × ${r.d.slice(0, 60)}`);
});
