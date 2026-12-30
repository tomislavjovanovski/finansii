import { DEFAULT_CATEGORIES } from '../categorization/domain/engine';
import type { Db } from '../imports/imports.repository';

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
