import type {
  CreateMerchantInput,
  MerchantDto,
  MerchantSuggestionDto,
  UpdateMerchantInput,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import { normalizeText } from '../../shared/text';
import { REVIEW_THRESHOLD } from '../categorization/domain/engine';
import { groupKeyOf } from '../categorization/domain/noise';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can } from '../households/policy';
import { visibleTransactionsWhere } from '../transactions/visibility';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

const merchantInclude = {
  aliases: { orderBy: { alias: 'asc' } },
  defaultCategory: { include: { parent: { select: { name: true } } } },
} satisfies Prisma.MerchantInclude;
type MerchantRecord = Prisma.MerchantGetPayload<{ include: typeof merchantInclude }>;

function toDto(merchant: MerchantRecord, transactionCount: number): MerchantDto {
  return {
    id: merchant.id,
    name: merchant.name,
    defaultCategory: merchant.defaultCategory
      ? {
          id: merchant.defaultCategory.id,
          name: merchant.defaultCategory.name,
          parentName: merchant.defaultCategory.parent?.name ?? null,
        }
      : null,
    aliases: merchant.aliases.map((alias) => ({ id: alias.id, alias: alias.alias })),
    transactionCount,
  };
}

export class MerchantsService {
  constructor(private readonly ctx: AppContext) {}

  private audit(caller: Caller, action: string, id: string) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'Merchant',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      ip: caller.ip,
    });
  }

  private requireManage(caller: Caller): void {
    if (!can(caller.membership.role, 'categorization:manage')) throw new ForbiddenError();
  }

  private async countsFor(caller: Caller): Promise<Map<string | null, number>> {
    const { household, memberId } = caller.membership;
    const rows = await this.ctx.prisma.transaction.groupBy({
      by: ['merchantId'],
      where: { ...visibleTransactionsWhere(household.id, memberId), merchantId: { not: null } },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.merchantId, row._count._all]));
  }

  async list(caller: Caller): Promise<MerchantDto[]> {
    const merchants = await this.ctx.prisma.merchant.findMany({
      where: { householdId: caller.membership.household.id, deletedAt: null },
      include: merchantInclude,
      orderBy: { name: 'asc' },
    });
    const counts = await this.countsFor(caller);
    return merchants.map((merchant) => toDto(merchant, counts.get(merchant.id) ?? 0));
  }

  private async get(caller: Caller, id: string): Promise<MerchantDto> {
    const merchant = await this.ctx.prisma.merchant.findFirst({
      where: { id, householdId: caller.membership.household.id, deletedAt: null },
      include: merchantInclude,
    });
    if (!merchant) throw new NotFoundError('Merchant not found.');
    const counts = await this.countsFor(caller);
    return toDto(merchant, counts.get(merchant.id) ?? 0);
  }

  private async assertCategory(
    householdId: string,
    categoryId: string | null | undefined,
  ): Promise<void> {
    if (!categoryId) return;
    const found = await this.ctx.prisma.category.findFirst({
      where: { id: categoryId, householdId, deletedAt: null },
    });
    if (!found)
      throw new ValidationError([{ path: 'defaultCategoryId', message: 'Category not found.' }]);
  }

  /** A name or alias may identify only one merchant in the household. */
  private async assertNamesFree(
    householdId: string,
    normalized: string[],
    exceptMerchantId?: string,
  ): Promise<void> {
    if (normalized.some((name) => name.length < 2)) {
      throw new ValidationError([
        { path: 'name', message: 'Names must contain at least 2 letters or digits.' },
      ]);
    }
    const [byName, byAlias] = await Promise.all([
      this.ctx.prisma.merchant.findFirst({
        where: {
          householdId,
          deletedAt: null,
          normalizedName: { in: normalized },
          ...(exceptMerchantId ? { id: { not: exceptMerchantId } } : {}),
        },
      }),
      this.ctx.prisma.merchantAlias.findFirst({
        where: {
          householdId,
          normalizedAlias: { in: normalized },
          ...(exceptMerchantId ? { merchantId: { not: exceptMerchantId } } : {}),
        },
      }),
    ]);
    if (byName || byAlias)
      throw new ConflictError(
        'MERCHANT_NAME_TAKEN',
        'Another merchant already uses this name or alias.',
      );
  }

  async create(caller: Caller, input: CreateMerchantInput): Promise<MerchantDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    await this.assertCategory(household.id, input.defaultCategoryId);
    const normalizedName = normalizeText(input.name);
    const aliases = [
      ...new Map(input.aliases.map((alias) => [normalizeText(alias), alias])).entries(),
    ].filter(([normalized]) => normalized !== normalizedName);
    await this.assertNamesFree(household.id, [
      normalizedName,
      ...aliases.map(([normalized]) => normalized),
    ]);

    try {
      const merchant = await this.ctx.prisma.$transaction(async (tx) => {
        const created = await tx.merchant.create({
          data: {
            householdId: household.id,
            name: input.name,
            normalizedName,
            defaultCategoryId: input.defaultCategoryId ?? null,
          },
        });
        await tx.merchantAlias.createMany({
          data: aliases.map(([normalizedAlias, alias]) => ({
            householdId: household.id,
            merchantId: created.id,
            alias,
            normalizedAlias,
          })),
        });
        return created;
      });
      await this.audit(caller, 'merchants.created', merchant.id);
      return this.get(caller, merchant.id);
    } catch (error) {
      throw this.translate(error);
    }
  }

  async update(caller: Caller, id: string, input: UpdateMerchantInput): Promise<MerchantDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    const existing = await this.get(caller, id);
    await this.assertCategory(household.id, input.defaultCategoryId);
    const normalizedName = input.name !== undefined ? normalizeText(input.name) : undefined;
    if (normalizedName !== undefined)
      await this.assertNamesFree(household.id, [normalizedName], id);

    try {
      await this.ctx.prisma.merchant.updateMany({
        where: { id, householdId: household.id },
        data: {
          ...(input.name !== undefined ? { name: input.name, normalizedName: normalizedName } : {}),
          ...(input.defaultCategoryId !== undefined
            ? { defaultCategoryId: input.defaultCategoryId }
            : {}),
        },
      });
    } catch (error) {
      throw this.translate(error);
    }
    await this.audit(caller, 'merchants.updated', existing.id);
    return this.get(caller, id);
  }

  async remove(caller: Caller, id: string): Promise<void> {
    this.requireManage(caller);
    const { household } = caller.membership;
    await this.get(caller, id);
    await this.ctx.prisma.$transaction(async (tx) => {
      // Transactions keep their category; they just stop pointing at the removed merchant.
      await tx.transaction.updateMany({
        where: { householdId: household.id, merchantId: id },
        data: { merchantId: null },
      });
      await tx.categorizationRule.updateMany({
        where: { householdId: household.id, merchantId: id },
        data: { merchantId: null },
      });
      await tx.merchantAlias.deleteMany({ where: { householdId: household.id, merchantId: id } });
      await tx.merchant.updateMany({
        where: { id, householdId: household.id },
        data: { deletedAt: new Date() },
      });
    });
    await this.audit(caller, 'merchants.deleted', id);
  }

  async addAlias(caller: Caller, id: string, alias: string): Promise<MerchantDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    const merchant = await this.get(caller, id);
    const normalizedAlias = normalizeText(alias);
    if (normalizedAlias === normalizeText(merchant.name)) {
      throw new ValidationError([{ path: 'alias', message: 'This is already the merchant name.' }]);
    }
    await this.assertNamesFree(household.id, [normalizedAlias], id);
    try {
      await this.ctx.prisma.merchantAlias.create({
        data: { householdId: household.id, merchantId: id, alias, normalizedAlias },
      });
    } catch (error) {
      throw this.translate(error);
    }
    await this.audit(caller, 'merchants.alias_added', id);
    return this.get(caller, id);
  }

  async removeAlias(caller: Caller, id: string, aliasId: string): Promise<MerchantDto> {
    this.requireManage(caller);
    await this.get(caller, id);
    const result = await this.ctx.prisma.merchantAlias.deleteMany({
      where: { id: aliasId, merchantId: id, householdId: caller.membership.household.id },
    });
    if (result.count === 0) throw new NotFoundError('Alias not found.');
    await this.audit(caller, 'merchants.alias_removed', id);
    return this.get(caller, id);
  }

  /**
   * Groups visible transactions that have no merchant by the first two words of their counterparty (or
   * description), so similar descriptions such as "LIDL SKOPJE 1" and "LIDL SKOPJE 7" become one proposal.
   */
  async suggestions(caller: Caller): Promise<MerchantSuggestionDto[]> {
    const { household, memberId } = caller.membership;
    const rows = await this.ctx.prisma.transaction.findMany({
      where: {
        ...visibleTransactionsWhere(household.id, memberId),
        merchantId: null,
        type: { not: 'TRANSFER' },
        // Only what is still unresolved: no category yet, or an automatic one that needs review.
        OR: [
          { categorySource: 'UNCATEGORIZED' },
          { categorySource: { not: 'MANUAL' }, categoryConfidence: { lt: REVIEW_THRESHOLD } },
        ],
      },
      select: { description: true, counterpartyName: true },
      orderBy: { transactionDate: 'desc' },
      take: 3000,
    });
    const groups = new Map<string, { example: string; count: number }>();
    for (const row of rows) {
      const key = groupKeyOf(row.description, row.counterpartyName);
      if (key.length < 3) continue;
      const group = groups.get(key) ?? {
        example: row.counterpartyName ?? row.description,
        count: 0,
      };
      group.count += 1;
      groups.set(key, group);
    }
    return [...groups.entries()]
      .filter(([, group]) => group.count >= 2)
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .slice(0, 25)
      .map(([key, group]) => ({ key, example: group.example, transactionCount: group.count }));
  }

  private translate(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return new ConflictError(
        'MERCHANT_NAME_TAKEN',
        'Another merchant already uses this name or alias.',
      );
    }
    return error;
  }
}
