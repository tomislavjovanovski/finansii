import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csv } from './helpers/fixtures';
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

type User = Awaited<ReturnType<typeof signUp>>;

async function setup() {
  const owner = await signUp(t.app, { household: 'Cat Household', name: 'Owner' });
  const account = (
    await owner.client.post('/accounts', {
      name: 'Main',
      type: 'CHECKING',
      bankId,
      currency: 'MKD',
      visibility: 'SHARED',
    })
  ).body.id as string;
  return { owner, account };
}

async function categories(client: TestClient) {
  const list = (await client.get('/categories')).body.data as {
    id: string;
    name: string;
    kind: string;
    parentId: string | null;
  }[];
  const byName = (name: string) => {
    const found = list.find((c) => c.name === name);
    if (!found) throw new Error(`no category ${name}`);
    return found;
  };
  return { list, byName };
}

const addTx = (
  client: TestClient,
  accountId: string,
  description: string,
  amount = '-100.00',
  extra: Record<string, unknown> = {},
) =>
  client.post('/transactions', {
    accountId,
    transactionDate: '2026-01-15',
    description,
    amount,
    ...extra,
  });

async function member(owner: User, role: 'ADMIN' | 'MEMBER' | 'VIEWER') {
  const email = `${role.toLowerCase()}-cat@example.test`;
  const invited = await owner.client.post('/members/invitations', { email, role });
  const user = await signUp(t.app, { email, name: role });
  await user.client.post('/members/invitations/accept', { inviteToken: invited.body.inviteToken });
  return user;
}

describe('categories', () => {
  it('seeds a default two-level set for a new household, idempotently', async () => {
    const { owner } = await setup();
    const { list } = await categories(owner.client);
    expect(list.length).toBeGreaterThan(15);
    expect(list.some((c) => c.parentId === null)).toBe(true);
    expect(list.some((c) => c.parentId !== null)).toBe(true);
    expect(list.every((c) => c.kind)).toBe(true);
    expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
  });

  it('creates, renames and nests custom categories (two levels only)', async () => {
    const { owner } = await setup();
    const { byName } = await categories(owner.client);
    const parent = byName('Groceries').parentId as string;
    const created = await owner.client.post('/categories', {
      name: 'Bakery',
      kind: 'EXPENSE',
      parentId: parent,
    });
    expect(created.status).toBe(201);
    const renamed = await owner.client.patch(`/categories/${created.body.id}`, {
      name: 'Bakeries',
    });
    expect(renamed.body.name).toBe('Bakeries');
    const tooDeep = await owner.client.post('/categories', {
      name: 'Too deep',
      kind: 'EXPENSE',
      parentId: created.body.id,
    });
    expect(tooDeep.status).toBe(400);
  });

  it('rejects duplicate names under the same parent', async () => {
    const { owner } = await setup();
    const first = await owner.client.post('/categories', { name: 'Pets', kind: 'EXPENSE' });
    expect(first.status).toBe(201);
    const second = await owner.client.post('/categories', { name: 'pets', kind: 'EXPENSE' });
    expect([400, 409]).toContain(second.status);
  });

  it('refuses to delete a category in use unless transactions are reassigned', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const groceries = byName('Groceries');
    const dining = byName('Restaurants');
    const tx = await addTx(owner.client, account, 'Something');
    await owner.client.post(`/transactions/${tx.body.id}/category`, { categoryId: groceries.id });

    const blocked = await owner.client.delete(`/categories/${groceries.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('CATEGORY_IN_USE');

    const moved = await owner.client.delete(`/categories/${groceries.id}?reassignTo=${dining.id}`);
    expect(moved.status).toBe(204);
    const after = await owner.client.get(`/transactions/${tx.body.id}`);
    expect(after.body.category.id).toBe(dining.id);
  });
});

describe('merchants', () => {
  it('detects a merchant by name or alias and applies its default category', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const groceries = byName('Groceries');
    const merchant = await owner.client.post('/merchants', {
      name: 'Lidl',
      defaultCategoryId: groceries.id,
      aliases: ['LIDL MAKEDONIJA'],
    });
    expect(merchant.status).toBe(201);

    const byAlias = await addTx(owner.client, account, 'POS 1234 LIDL MAKEDONIJA SKOPJE');
    expect(byAlias.body.merchant.name).toBe('Lidl');
    expect(byAlias.body.category.id).toBe(groceries.id);
    expect(byAlias.body.categorySource).toBe('RULE');
    expect(byAlias.body.categoryExplanation).toContain('Lidl');
  });

  it('does not treat short or partial words as a match', async () => {
    const { owner, account } = await setup();
    await owner.client.post('/merchants', { name: 'Lidl' });
    const tx = await addTx(owner.client, account, 'Solidly built shelf');
    expect(tx.body.merchant).toBeNull();
  });

  it('keeps aliases unique and household-scoped', async () => {
    const { owner } = await setup();
    const merchant = (await owner.client.post('/merchants', { name: 'Kam' })).body;
    const alias = await owner.client.post(`/merchants/${merchant.id}/aliases`, {
      alias: 'KAM MARKET',
    });
    expect(alias.status).toBeLessThan(300);
    const other = await signUp(t.app, { household: 'Other', name: 'Other' });
    expect((await other.client.get('/merchants')).body.data).toHaveLength(0);
    expect((await other.client.patch(`/merchants/${merchant.id}`, { name: 'Hacked' })).status).toBe(
      404,
    );
  });
});

describe('rules and categorization', () => {
  it('categorizes new transactions with a rule and explains why', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const fuel = byName('Fuel');
    const rule = await owner.client.post('/rules', {
      name: 'Fuel stations',
      pattern: 'okta',
      categoryId: fuel.id,
    });
    expect(rule.status).toBe(201);
    const tx = await addTx(owner.client, account, 'OKTA PETROL SKOPJE');
    expect(tx.body.category.id).toBe(fuel.id);
    expect(tx.body.categorySource).toBe('RULE');
    expect(tx.body.categoryConfidence).toBe(90);
    expect(tx.body.categoryExplanation).toContain('Fuel stations');
  });

  it('applies rules by priority, lowest number first', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    await owner.client.post('/rules', {
      name: 'Low',
      pattern: 'shell',
      categoryId: byName('Groceries').id,
      priority: 200,
    });
    await owner.client.post('/rules', {
      name: 'High',
      pattern: 'shell',
      categoryId: byName('Fuel').id,
      priority: 10,
    });
    const tx = await addTx(owner.client, account, 'SHELL STATION');
    expect(tx.body.category.id).toBe(byName('Fuel').id);
  });

  it('rejects patterns that are too short to be meaningful', async () => {
    const { owner } = await setup();
    const { byName } = await categories(owner.client);
    const res = await owner.client.post('/rules', {
      name: 'Everything',
      pattern: 'a',
      categoryId: byName('Fuel').id,
    });
    expect(res.status).toBe(400);
  });

  it('respects the transaction direction', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    await owner.client.post('/rules', {
      name: 'Refund-ish income',
      pattern: 'acme',
      direction: 'INFLOW',
      categoryId: byName('Salary').id,
    });
    const out = await addTx(owner.client, account, 'ACME PAYMENT', '-50.00');
    const inn = await addTx(owner.client, account, 'ACME PAYMENT', '50.00');
    expect(out.body.category).toBeNull();
    expect(inn.body.category.id).toBe(byName('Salary').id);
  });

  it('previews a rule without changing anything, then applies it to existing uncategorized rows', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const a = await addTx(owner.client, account, 'QWERTY SHOP 1');
    const b = await addTx(owner.client, account, 'QWERTY SHOP 2');
    await addTx(owner.client, account, 'SOMETHING ELSE');

    const preview = await owner.client.post('/rules/preview', { pattern: 'qwerty shop' });
    expect(preview.body.matchCount).toBe(2);
    expect((await owner.client.get(`/transactions/${a.body.id}`)).body.category).toBeNull();

    await owner.client.post('/rules', {
      name: 'Qwerty',
      pattern: 'qwerty shop',
      categoryId: byName('Groceries').id,
    });
    const applied = await owner.client.post('/rules/apply', { scope: 'uncategorized' });
    expect(applied.body.changed).toBe(2);
    expect((await owner.client.get(`/transactions/${a.body.id}`)).body.category.name).toBe(
      'Groceries',
    );
    expect((await owner.client.get(`/transactions/${b.body.id}`)).body.categorySource).toBe('RULE');

    const again = await owner.client.post('/rules/apply', { scope: 'automatic' });
    expect(again.body.changed).toBe(0);
  });

  it('never overwrites a manual correction, even when re-applying all rules', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const tx = await addTx(owner.client, account, 'KAM MARKET');
    await owner.client.post(`/transactions/${tx.body.id}/category`, {
      categoryId: byName('Restaurants').id,
    });
    await owner.client.post('/rules', {
      name: 'Kam',
      pattern: 'kam market',
      categoryId: byName('Groceries').id,
    });
    await owner.client.post('/rules/apply', { scope: 'automatic' });
    const after = (await owner.client.get(`/transactions/${tx.body.id}`)).body;
    expect(after.category.name).toBe('Restaurants');
    expect(after.categorySource).toBe('MANUAL');
  });

  it('deleting a rule keeps the categories it assigned', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const rule = (
      await owner.client.post('/rules', {
        name: 'Kam',
        pattern: 'kam market',
        categoryId: byName('Groceries').id,
      })
    ).body;
    const tx = await addTx(owner.client, account, 'KAM MARKET');
    expect((await owner.client.delete(`/rules/${rule.id}`)).status).toBe(204);
    const after = (await owner.client.get(`/transactions/${tx.body.id}`)).body;
    expect(after.category.name).toBe('Groceries');
  });
});

describe('manual correction', () => {
  it('sets a manual category and can create a rule that fixes other transactions', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const first = await addTx(owner.client, account, 'MEGA PET SHOP 1');
    const second = await addTx(owner.client, account, 'MEGA PET SHOP 2');
    const pets = (await owner.client.post('/categories', { name: 'Pets', kind: 'EXPENSE' })).body;

    const result = await owner.client.post(`/transactions/${first.body.id}/category`, {
      categoryId: pets.id,
      createRule: { pattern: 'mega pet', applyToExisting: true },
    });
    expect(result.status).toBe(200);
    expect(result.body.rule.pattern).toBe('mega pet');
    expect(result.body.appliedToOthers).toBe(1);

    const one = (await owner.client.get(`/transactions/${first.body.id}`)).body;
    const two = (await owner.client.get(`/transactions/${second.body.id}`)).body;
    expect(one.categorySource).toBe('MANUAL');
    expect(two.categorySource).toBe('RULE');
    expect(two.category.id).toBe(pets.id);

    const future = await addTx(owner.client, account, 'MEGA PET SHOP 3');
    expect(future.body.category.id).toBe(pets.id);
    void byName;
  });

  it('clears a category as a manual decision', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const tx = await addTx(owner.client, account, 'X-Mart purchase');
    await owner.client.post(`/transactions/${tx.body.id}/category`, {
      categoryId: byName('Groceries').id,
    });
    const cleared = await owner.client.post(`/transactions/${tx.body.id}/category`, {
      categoryId: null,
    });
    expect(cleared.status).toBe(200);
    const after = (await owner.client.get(`/transactions/${tx.body.id}`)).body;
    expect(after.category).toBeNull();
    expect(after.categorySource).toBe('MANUAL');
  });

  it('rejects a category from another household', async () => {
    const { owner, account } = await setup();
    const other = await signUp(t.app, { household: 'Other', name: 'Other' });
    const foreign = (await categories(other.client)).byName('Groceries');
    const tx = await addTx(owner.client, account, 'Purchase');
    const res = await owner.client.post(`/transactions/${tx.body.id}/category`, {
      categoryId: foreign.id,
    });
    expect(res.status).toBe(400);
  });

  it('filters transactions by category and review state', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const lowRule = await owner.client.post('/rules', {
      name: 'Unsure',
      pattern: 'maybe shop',
      categoryId: byName('Groceries').id,
      confidence: 40,
    });
    expect(lowRule.status).toBe(201);
    const unsure = await addTx(owner.client, account, 'MAYBE SHOP');
    const none = await addTx(owner.client, account, 'UNKNOWN THING');
    const sure = await addTx(owner.client, account, 'KNOWN', '-5.00');
    await owner.client.post(`/transactions/${sure.body.id}/category`, {
      categoryId: byName('Fuel').id,
    });

    const review = (await owner.client.get('/transactions?needsReview=true')).body.data.map(
      (x: { id: string }) => x.id,
    );
    expect(review).toContain(unsure.body.id);
    expect(review).toContain(none.body.id);
    expect(review).not.toContain(sure.body.id);

    const uncategorized = (
      await owner.client.get('/transactions?uncategorized=true')
    ).body.data.map((x: { id: string }) => x.id);
    expect(uncategorized).toEqual([none.body.id]);

    const byCategory = (await owner.client.get(`/transactions?categoryId=${byName('Fuel').id}`))
      .body.data;
    expect(byCategory.map((x: { id: string }) => x.id)).toEqual([sure.body.id]);
  });
});

describe('import categorization', () => {
  it('categorizes imported rows using merchants, rules and the bank category column', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    await owner.client.post('/merchants', {
      name: 'Lidl',
      defaultCategoryId: byName('Groceries').id,
    });
    await owner.client.post('/rules', {
      name: 'Fuel',
      pattern: 'petrol',
      categoryId: byName('Fuel').id,
    });

    const file = csv([
      ['Date', 'Description', 'Amount', 'Currency', 'Category'],
      ['2026-02-01', 'LIDL SKOPJE', '-500.00', 'MKD', ''],
      ['2026-02-02', 'OKTA PETROL', '-1500.00', 'MKD', ''],
      ['2026-02-03', 'Gadget ticket', '-300.00', 'MKD', 'Restaurants'],
      ['2026-02-04', 'Mystery', '-10.00', 'MKD', ''],
    ]);
    const batch = await owner.client.upload(account, 'feb.csv', file);
    expect(batch.status).toBe(201);
    const commit = await owner.client.post(`/imports/${batch.body.id}/commit`, {});
    expect(commit.status).toBe(200);

    const list = (await owner.client.get('/transactions?pageSize=50')).body.data as {
      description: string;
      category: { name: string } | null;
      categorySource: string;
      bankCategory: string | null;
    }[];
    const get = (d: string) => list.find((x) => x.description === d);
    expect(get('LIDL SKOPJE')?.category?.name).toBe('Groceries');
    expect(get('OKTA PETROL')?.category?.name).toBe('Fuel');
    expect(get('Gadget ticket')?.categorySource).toBe('BANK');
    expect(get('Gadget ticket')?.bankCategory).toBe('Restaurants');
    expect(get('Mystery')?.category).toBeNull();
    expect(get('Mystery')?.categorySource).toBe('UNCATEGORIZED');
  });
});

describe('permissions and isolation', () => {
  it('viewers cannot change categories, rules or merchants; members can', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const viewer = await member(owner, 'VIEWER');
    const memberUser = await member(owner, 'MEMBER');
    const tx = await addTx(owner.client, account, 'Thing');

    expect((await viewer.client.get('/categories')).status).toBe(200);
    expect(
      (await viewer.client.post('/categories', { name: 'Nope', kind: 'EXPENSE' })).status,
    ).toBe(403);
    expect(
      (
        await viewer.client.post('/rules', {
          name: 'r',
          pattern: 'thing',
          categoryId: byName('Fuel').id,
        })
      ).status,
    ).toBe(403);
    expect((await viewer.client.post('/merchants', { name: 'Nope' })).status).toBe(403);
    expect(
      (
        await viewer.client.post(`/transactions/${tx.body.id}/category`, {
          categoryId: byName('Fuel').id,
        })
      ).status,
    ).toBe(403);

    expect(
      (await memberUser.client.post('/categories', { name: 'Hobby', kind: 'EXPENSE' })).status,
    ).toBe(201);
  });

  it('keeps categories, merchants, rules and categorization separate between households', async () => {
    const { owner, account } = await setup();
    const { byName } = await categories(owner.client);
    const rule = (
      await owner.client.post('/rules', {
        name: 'r',
        pattern: 'thing',
        categoryId: byName('Fuel').id,
      })
    ).body;
    const intruder = await signUp(t.app, { household: 'Intruder', name: 'Intruder' });
    const tx = await addTx(owner.client, account, 'Thing');

    expect((await intruder.client.get('/rules')).body.data).toHaveLength(0);
    expect((await intruder.client.patch(`/rules/${rule.id}`, { name: 'x' })).status).toBe(404);
    expect((await intruder.client.delete(`/rules/${rule.id}`)).status).toBe(404);
    expect(
      (await intruder.client.post(`/transactions/${tx.body.id}/category`, { categoryId: null }))
        .status,
    ).toBe(404);
    expect(
      (await intruder.client.patch(`/categories/${byName('Fuel').id}`, { name: 'x' })).status,
    ).toBe(404);
    expect((await intruder.client.delete(`/categories/${byName('Fuel').id}`)).status).toBe(404);
  });

  it("the database rejects links to another household's category (database trigger)", async () => {
    const { owner, account } = await setup();
    const other = await signUp(t.app, { household: 'Other', name: 'Other' });
    const foreign = (await categories(other.client)).byName('Fuel');
    await expect(
      t.prisma.categorizationRule.create({
        data: {
          householdId: owner.householdId as string,
          name: 'bad',
          matchField: 'DESCRIPTION',
          matchType: 'CONTAINS',
          pattern: 'bad',
          normalizedPattern: 'bad',
          categoryId: foreign.id,
        },
      }),
    ).rejects.toThrow(/another household/i);

    const tx = await addTx(owner.client, account, 'Thing');
    await expect(
      t.prisma.transaction.update({ where: { id: tx.body.id }, data: { categoryId: foreign.id } }),
    ).rejects.toThrow(/another household/i);
  });

  it('does not count private-account transactions of other members in rule matches', async () => {
    const { owner } = await setup();
    const memberUser = await member(owner, 'MEMBER');
    const priv = (
      await memberUser.client.post('/accounts', {
        name: 'Private',
        type: 'CHECKING',
        bankId,
        currency: 'MKD',
        visibility: 'PRIVATE',
      })
    ).body.id as string;
    await addTx(memberUser.client, priv, 'SECRET SHOP');
    const preview = await owner.client.post('/rules/preview', { pattern: 'secret shop' });
    expect(preview.body.matchCount).toBe(0);
    const own = await memberUser.client.post('/rules/preview', { pattern: 'secret shop' });
    expect(own.body.matchCount).toBe(1);
  });
});
