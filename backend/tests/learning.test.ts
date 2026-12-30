import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  firstBankId,
  resetDatabase,
  signUp,
  type TestApp,
  type TestClient,
} from './helpers/testApp';

let t: TestApp;
let bankId: string;
beforeAll(async () => {
  t = createTestApp();
  bankId = await firstBankId(t.prisma);
});
afterAll(() => t.close());
beforeEach(() => resetDatabase(t.prisma));

async function setup() {
  const owner = await signUp(t.app, { household: 'Learning', name: 'Owner' });
  const account = (
    await owner.client.post('/accounts', {
      name: 'Main',
      type: 'CHECKING',
      bankId,
      currency: 'MKD',
      visibility: 'SHARED',
    })
  ).body.id as string;
  const cats = (await owner.client.get('/categories')).body.data as { id: string; name: string }[];
  const cat = (name: string) => cats.find((c) => c.name === name)?.id as string;
  return { owner, account, cat };
}

const add = (client: TestClient, accountId: string, description: string, amount = '-100.00') =>
  client.post('/transactions', { accountId, transactionDate: '2026-03-10', description, amount });

describe('learning from a mapping', () => {
  it('groups similar unresolved transactions, ignoring city, numbers and terminal codes', async () => {
    const { owner, account } = await setup();
    await add(owner.client, account, 'KUMANOVO ZETA PREPER 12');
    await add(owner.client, account, 'SKOPJE ZETA PREPER 7');
    await add(owner.client, account, 'KUMANOVO OTHER SHOP');
    const groups = (await owner.client.get('/categorization/groups')).body.data;
    expect(groups.map((g: any) => [g.key, g.count])).toEqual([
      ['zeta preper', 2],
      ['other shop', 1],
    ]);
    expect(groups[0]).toMatchObject({ currency: 'MKD', total: '-200.00', suggestion: null });
  });

  it('maps a whole group, learns a tag, and categorizes future transactions by itself', async () => {
    const { owner, account, cat } = await setup();
    await add(owner.client, account, 'KUMANOVO ZETA PREPER 12');
    await add(owner.client, account, 'SKOPJE ZETA PREPER 7');
    const result = await owner.client.post('/categorization/groups/apply', {
      key: 'zeta preper',
      categoryId: cat('Groceries'),
    });
    expect(result.status).toBe(200);
    expect(result.body.applied).toBe(2);
    expect(result.body.rule).toMatchObject({
      matchField: 'ANY',
      matchType: 'CONTAINS',
      pattern: 'zeta preper',
    });

    expect((await owner.client.get('/categorization/groups')).body.data).toEqual([]);
    const future = await add(owner.client, account, 'BITOLA ZETA PREPER 99');
    expect(future.body.category.name).toBe('Groceries');
    expect(future.body.categoryExplanation).toContain('zeta preper');
  });

  it('suggests the category already used for similar transactions', async () => {
    const { owner, account, cat } = await setup();
    const first = await add(owner.client, account, 'KUMANOVO ZETA PREPER 1');
    await owner.client.post(`/transactions/${first.body.id}/category`, {
      categoryId: cat('Groceries'),
    });
    // An unrelated rule resets the second one to review so it appears in a group.
    await add(owner.client, account, 'SKOPJE ZETA PREPER 2');
    const second = (await owner.client.get('/transactions?uncategorized=true')).body.data;
    expect(second).toHaveLength(1);
    const groups = (await owner.client.get('/categorization/groups')).body.data;
    expect(groups[0].suggestion).toMatchObject({ name: 'Groceries', count: 1 });
  });

  it('never duplicates a rule for the same keyword: mapping again re-points it', async () => {
    const { owner, account, cat } = await setup();
    await add(owner.client, account, 'ZETA PREPER 1');
    await owner.client.post('/categorization/groups/apply', {
      key: 'zeta preper',
      categoryId: cat('Groceries'),
    });
    await owner.client.post('/categorization/groups/apply', {
      key: 'zeta preper',
      categoryId: cat('Restaurants'),
    });
    const rules = (await owner.client.get('/rules')).body.data.filter(
      (r: any) => r.pattern === 'zeta preper',
    );
    expect(rules).toHaveLength(1);
    expect(rules[0].category.name).toBe('Restaurants');
    // A manual correction on one transaction with the same keyword reuses that rule too.
    const tx = await add(owner.client, account, 'ZETA PREPER 2');
    await owner.client.post(`/transactions/${tx.body.id}/category`, {
      categoryId: cat('Coffee'),
      createRule: {
        pattern: 'zeta preper',
        matchField: 'ANY',
        matchType: 'CONTAINS',
        applyToExisting: false,
      },
    });
    const after = (await owner.client.get('/rules')).body.data.filter(
      (r: any) => r.pattern === 'zeta preper',
    );
    expect(after).toHaveLength(1);
  });

  it('never overwrites a manual choice, even for a matching transaction', async () => {
    const { owner, account, cat } = await setup();
    const manual = await add(owner.client, account, 'ZETA PREPER 1');
    await owner.client.post(`/transactions/${manual.body.id}/category`, {
      categoryId: cat('Coffee'),
    });
    await add(owner.client, account, 'ZETA PREPER 2');
    await owner.client.post('/categorization/groups/apply', {
      key: 'zeta preper',
      categoryId: cat('Groceries'),
    });
    const after = (await owner.client.get(`/transactions/${manual.body.id}`)).body;
    expect(after.category.name).toBe('Coffee');
    expect(after.categorySource).toBe('MANUAL');
  });

  it('validates input and enforces permissions and isolation', async () => {
    const { owner, account, cat } = await setup();
    await add(owner.client, account, 'ZETA PREPER 1');
    expect(
      (
        await owner.client.post('/categorization/groups/apply', {
          key: 'ab',
          categoryId: cat('Groceries'),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await owner.client.post('/categorization/groups/apply', {
          key: 'zeta preper',
          categoryId: '00000000-0000-4000-8000-000000000000',
        })
      ).status,
    ).toBe(400);

    const stranger = await signUp(t.app, { household: 'Other', name: 'Other' });
    expect((await stranger.client.get('/categorization/groups')).body.data).toEqual([]);
    // A category from another household is not accepted.
    const foreign = ((await stranger.client.get('/categories')).body.data as any[]).find(
      (c) => c.name === 'Fuel',
    ).id;
    expect(
      (
        await owner.client.post('/categorization/groups/apply', {
          key: 'zeta preper',
          categoryId: foreign,
        })
      ).status,
    ).toBe(400);

    const invited = await owner.client.post('/members/invitations', {
      email: 'viewer-learn@example.test',
      role: 'VIEWER',
    });
    const viewer = await signUp(t.app, { email: 'viewer-learn@example.test', name: 'Viewer' });
    await viewer.client.post('/members/invitations/accept', {
      inviteToken: invited.body.inviteToken,
    });
    expect((await viewer.client.get('/categorization/groups')).status).toBe(200);
    expect(
      (
        await viewer.client.post('/categorization/groups/apply', {
          key: 'zeta preper',
          categoryId: cat('Groceries'),
        })
      ).status,
    ).toBe(403);
  });
});
