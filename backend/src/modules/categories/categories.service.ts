import type { CategoryDto, CreateCategoryInput, UpdateCategoryInput } from '@finansii/shared';
import { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { DEFAULT_CATEGORIES } from '../categorization/domain/engine';
import { can } from '../households/policy';
import type { Db } from '../imports/imports.repository';
import { visibleTransactionsWhere } from '../transactions/visibility';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

/**
 * Creates the default category tree for a household. Idempotent: does nothing if the household has ever
 * had a category (so a user who deleted a default does not get it back).
 */
export async function seedDefaultCategories(db: Db, householdId: string): Promise<void> {
  if ((await db.category.count({ where: { householdId } })) > 0) return;
  let order = 0;
  for (const parent of DEFAULT_CATEGORIES) {
    const created = await db.category.create({
      data: {
        householdId,
        name: parent.name,
        kind: parent.kind,
        isSystem: true,
        sortOrder: (order += 10),
      },
    });
    let childOrder = 0;
    await db.category.createMany({
      data: parent.children.map((child) => ({
        householdId,
        parentId: created.id,
        name: child.name,
        kind: child.kind,
        isSystem: true,
        sortOrder: (childOrder += 10),
      })),
    });
  }
}

export class CategoriesService {
  constructor(private readonly ctx: AppContext) {}

  private audit(caller: Caller, action: string, id: string, metadata?: Prisma.InputJsonObject) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'Category',
      entityId: id,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  private requireManage(caller: Caller): void {
    if (!can(caller.membership.role, 'categorization:manage')) throw new ForbiddenError();
  }

  async list(caller: Caller): Promise<CategoryDto[]> {
    const { household, memberId } = caller.membership;
    await seedDefaultCategories(this.ctx.prisma, household.id);

    const [categories, counts] = await Promise.all([
      this.ctx.prisma.category.findMany({
        where: { householdId: household.id, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      // Counts only cover transactions this member may see, so private accounts never leak through totals.
      this.ctx.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: { ...visibleTransactionsWhere(household.id, memberId), categoryId: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const countById = new Map(counts.map((row) => [row.categoryId, row._count._all]));
    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      kind: category.kind,
      parentId: category.parentId,
      isSystem: category.isSystem,
      sortOrder: category.sortOrder,
      transactionCount: countById.get(category.id) ?? 0,
    }));
  }

  private async liveCategory(householdId: string, id: string) {
    const category = await this.ctx.prisma.category.findFirst({
      where: { id, householdId, deletedAt: null },
    });
    if (!category) throw new NotFoundError('Category not found.');
    return category;
  }

  private async assertValidParent(
    householdId: string,
    parentId: string,
    selfId?: string,
  ): Promise<void> {
    const parent = await this.ctx.prisma.category.findFirst({
      where: { id: parentId, householdId, deletedAt: null },
    });
    if (!parent)
      throw new ValidationError([{ path: 'parentId', message: 'Parent category not found.' }]);
    if (parent.parentId !== null) {
      throw new ValidationError([
        { path: 'parentId', message: 'Categories can only be nested one level deep.' },
      ]);
    }
    if (selfId && parent.id === selfId) {
      throw new ValidationError([
        { path: 'parentId', message: 'A category cannot be its own parent.' },
      ]);
    }
  }

  async create(caller: Caller, input: CreateCategoryInput): Promise<CategoryDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    if (input.parentId) await this.assertValidParent(household.id, input.parentId);
    try {
      const category = await this.ctx.prisma.category.create({
        data: {
          householdId: household.id,
          name: input.name,
          kind: input.kind,
          parentId: input.parentId ?? null,
          sortOrder: 1000,
        },
      });
      await this.audit(caller, 'categories.created', category.id, { kind: input.kind });
      return {
        id: category.id,
        name: category.name,
        kind: category.kind,
        parentId: category.parentId,
        isSystem: false,
        sortOrder: category.sortOrder,
        transactionCount: 0,
      };
    } catch (error) {
      throw this.translate(error);
    }
  }

  async update(caller: Caller, id: string, input: UpdateCategoryInput): Promise<CategoryDto> {
    this.requireManage(caller);
    const { household } = caller.membership;
    const existing = await this.liveCategory(household.id, id);

    if (input.parentId !== undefined && input.parentId !== null) {
      await this.assertValidParent(household.id, input.parentId, id);
      const hasChildren = await this.ctx.prisma.category.count({
        where: { parentId: id, deletedAt: null },
      });
      if (hasChildren > 0) {
        throw new ValidationError([
          {
            path: 'parentId',
            message: 'A category that has sub-categories cannot be moved under another one.',
          },
        ]);
      }
    }
    try {
      await this.ctx.prisma.category.updateMany({
        where: { id, householdId: household.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
    } catch (error) {
      throw this.translate(error);
    }
    await this.audit(caller, 'categories.updated', existing.id, { fields: Object.keys(input) });
    const [updated] = (await this.list(caller)).filter((category) => category.id === id);
    if (!updated) throw new NotFoundError('Category not found.');
    return updated;
  }

  /**
   * Soft delete. A category that still has sub-categories cannot be deleted; one that is in use needs a
   * replacement (`reassignTo`) so no transaction, rule or merchant is left pointing at nothing.
   */
  async remove(caller: Caller, id: string, reassignTo: string | undefined): Promise<void> {
    this.requireManage(caller);
    const { household } = caller.membership;
    const existing = await this.liveCategory(household.id, id);

    if ((await this.ctx.prisma.category.count({ where: { parentId: id, deletedAt: null } })) > 0) {
      throw new ConflictError('CATEGORY_HAS_CHILDREN', 'Delete or move the sub-categories first.');
    }
    const [transactions, rules, merchants] = await Promise.all([
      this.ctx.prisma.transaction.count({ where: { householdId: household.id, categoryId: id } }),
      this.ctx.prisma.categorizationRule.count({
        where: { householdId: household.id, categoryId: id },
      }),
      this.ctx.prisma.merchant.count({
        where: { householdId: household.id, defaultCategoryId: id, deletedAt: null },
      }),
    ]);
    const inUse = transactions + rules + merchants > 0;
    if (inUse && !reassignTo) {
      throw new ConflictError(
        'CATEGORY_IN_USE',
        `This category is used by ${transactions} transaction(s), ${rules} rule(s) and ${merchants} merchant(s). Choose another category to move them to.`,
      );
    }
    if (reassignTo) {
      if (reassignTo === id)
        throw new ValidationError([
          { path: 'reassignTo', message: 'Choose a different category.' },
        ]);
      const target = await this.liveCategory(household.id, reassignTo);
      if (
        target.parentId === null &&
        (await this.ctx.prisma.category.count({
          where: { parentId: target.id, deletedAt: null },
        })) > 0
      ) {
        throw new ValidationError([
          {
            path: 'reassignTo',
            message: 'Choose a sub-category (or a category without sub-categories).',
          },
        ]);
      }
    }

    await this.ctx.prisma.$transaction(async (tx) => {
      if (reassignTo) {
        await tx.transaction.updateMany({
          where: { householdId: household.id, categoryId: id },
          data: { categoryId: reassignTo },
        });
        await tx.categorizationRule.updateMany({
          where: { householdId: household.id, categoryId: id },
          data: { categoryId: reassignTo },
        });
        await tx.merchant.updateMany({
          where: { householdId: household.id, defaultCategoryId: id },
          data: { defaultCategoryId: reassignTo },
        });
      }
      await tx.category.updateMany({
        where: { id, householdId: household.id },
        data: { deletedAt: new Date() },
      });
    });
    await this.audit(caller, 'categories.deleted', existing.id, {
      reassigned: Boolean(reassignTo),
    });
  }

  private translate(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return new ConflictError(
        'CATEGORY_NAME_TAKEN',
        'A category with this name already exists here.',
      );
    }
    return error;
  }
}
