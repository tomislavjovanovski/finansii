import type { BuiltinRuleDto, CategoryDto, RuleDto } from '@finansii/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field } from '@/components/ui/field';
import { ErrorState, LoadingRows } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { CategoryDialog } from './category-dialog';
import { CategorySelect } from './category-select';
import { useBuiltinRules, useCategories, useDeleteCategory, useRules } from './queries';
import { TagList, isTagRule } from './tag-list';

function DeleteCategory({ category, all }: { category: CategoryDto; all: CategoryDto[] }) {
  const { t, categoryName } = useI18n();
  const remove = useDeleteCategory();
  const [open, setOpen] = useState(false);
  const [reassignTo, setReassignTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inUse = category.transactionCount > 0;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('cat.delete.aria', { name: categoryName(category.name) })}
        onClick={() => {
          setReassignTo('');
          setError(null);
          setOpen(true);
        }}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('cat.delete.title', { name: categoryName(category.name) })}
        description={
          inUse
            ? t('cat.delete.inUse', { count: category.transactionCount })
            : t('cat.delete.unused')
        }
        confirmLabel={t('common.delete')}
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (inUse && !reassignTo) {
            setError(t('cat.delete.chooseTarget'));
            return;
          }
          remove.mutate(
            { id: category.id, reassignTo: reassignTo || undefined },
            {
              onSuccess: () => setOpen(false),
              onError: (err) =>
                setError(err instanceof ApiError ? err.message : t('common.error.generic')),
            },
          );
        }}
      >
        {error && <Alert variant="error">{error}</Alert>}
        {inUse && (
          <Field id={`reassign-${category.id}`} label={t('cat.delete.moveTo')}>
            <CategorySelect
              id={`reassign-${category.id}`}
              categories={all}
              excludeId={category.id}
              noneLabel={t('cat.delete.choose')}
              value={reassignTo}
              onChange={(event) => setReassignTo(event.target.value)}
            />
          </Field>
        )}
      </ConfirmDialog>
    </>
  );
}

function CategoryRow({
  category,
  all,
  canManage,
  indent,
  rules,
  builtin,
}: {
  category: CategoryDto;
  all: CategoryDto[];
  canManage: boolean;
  indent?: boolean;
  rules: RuleDto[];
  builtin: BuiltinRuleDto[];
}) {
  const { t, categoryName } = useI18n();
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span className={indent ? 'pl-5' : 'font-medium'}>{categoryName(category.name)}</span>
        <Badge variant="secondary">{t(`cat.kind.${category.kind}`)}</Badge>
        <span className="ml-auto text-xs text-muted-foreground tabular">
          {t('cat.transactions', { count: category.transactionCount })}
        </span>
        {canManage && (
          <span className="flex">
            <CategoryDialog
              category={category}
              trigger={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('cat.edit.aria', { name: categoryName(category.name) })}
                >
                  <Pencil aria-hidden="true" />
                </Button>
              }
            />
            <DeleteCategory category={category} all={all} />
          </span>
        )}
      </div>
      <div className={indent ? 'pl-5' : undefined}>
        <TagList
          category={category}
          tags={rules.filter((rule) => rule.category.id === category.id && isTagRule(rule))}
          builtin={builtin}
          canManage={canManage}
        />
      </div>
    </li>
  );
}

export function CategoriesTab({ canManage }: { canManage: boolean }) {
  const { t, categoryName } = useI18n();
  const query = useCategories();
  const rules = useRules().data ?? [];
  const builtin = useBuiltinRules().data ?? [];
  if (query.isPending) return <LoadingRows rows={4} />;
  if (query.isError) {
    return <ErrorState message={t('cat.error.load')} onRetry={() => void query.refetch()} />;
  }
  const all = query.data;
  const parents = all.filter((c) => c.parentId === null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('cat.intro')}</p>
        {canManage && (
          <CategoryDialog
            trigger={
              <Button>
                <Plus aria-hidden="true" /> {t('cat.add')}
              </Button>
            }
          />
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {parents.map((parent) => {
          const children = all.filter((c) => c.parentId === parent.id);
          const total =
            parent.transactionCount + children.reduce((sum, c) => sum + c.transactionCount, 0);
          return (
            <section key={parent.id} className="rounded-xl border bg-card">
              <header className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                <h3 className="text-sm font-semibold">{categoryName(parent.name)}</h3>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground tabular">
                    {t('cat.transactions', { count: total })}
                  </span>
                  {canManage && (
                    <CategoryDialog
                      defaultParentId={parent.id}
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('cat.addChild.aria', { name: categoryName(parent.name) })}
                        >
                          <Plus aria-hidden="true" />
                        </Button>
                      }
                    />
                  )}
                </div>
              </header>
              <ul className="divide-y">
                {children.length === 0 && (
                  <CategoryRow
                    category={parent}
                    all={all}
                    canManage={canManage}
                    rules={rules}
                    builtin={builtin}
                  />
                )}
                {children.map((child) => (
                  <CategoryRow
                    key={child.id}
                    category={child}
                    all={all}
                    canManage={canManage}
                    indent
                    rules={rules}
                    builtin={builtin}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
