import type { CategoryDto } from '@finansii/shared';
import { Select } from '@/components/ui/select';
import { useI18n } from '@/i18n/provider';
import type { ComponentProps } from 'react';

/** Categories that can be assigned to a transaction: the ones that are not a group for other categories. */
export function assignableCategories(categories: readonly CategoryDto[]): CategoryDto[] {
  const parents = new Set(categories.map((c) => c.parentId).filter(Boolean));
  return categories.filter((c) => !parents.has(c.id));
}

/**
 * Native select with categories grouped under their parent. Only categories that can hold transactions are
 * offered, so a transaction is never filed under a group heading.
 */
export function CategorySelect({
  categories,
  noneLabel,
  excludeId,
  ...props
}: Omit<ComponentProps<typeof Select>, 'children'> & {
  categories: readonly CategoryDto[];
  /** Label of the empty option; omit to require a choice. */
  noneLabel?: string;
  excludeId?: string;
}) {
  const { t, categoryName } = useI18n();
  const byId = new Map(categories.map((c) => [c.id, c]));
  const leaves = assignableCategories(categories).filter((c) => c.id !== excludeId);
  const groups = new Map<string, CategoryDto[]>();
  for (const leaf of leaves) {
    const parent = leaf.parentId ? byId.get(leaf.parentId) : undefined;
    const label = parent ? categoryName(parent.name) : t('categories.select.topLevel');
    groups.set(label, [...(groups.get(label) ?? []), leaf]);
  }
  return (
    <Select {...props}>
      {noneLabel !== undefined && <option value="">{noneLabel}</option>}
      {[...groups.entries()].map(([label, items]) => (
        <optgroup key={label} label={label}>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {categoryName(item.name)}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
