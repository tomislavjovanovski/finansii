import type { MerchantDto } from '@finansii/shared';
import { Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { CategorySelect } from './category-select';
import {
  useAddAlias,
  useCategories,
  useCreateMerchant,
  useDeleteMerchant,
  useMerchantSuggestions,
  useMerchants,
  useRemoveAlias,
  useUpdateMerchant,
} from './queries';

function titleCase(text: string): string {
  return text.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

function MerchantDialog({
  trigger,
  merchant,
  initialName,
}: {
  trigger: ReactNode;
  merchant?: MerchantDto;
  initialName?: string;
}) {
  const { t } = useI18n();
  const categories = useCategories();
  const create = useCreateMerchant();
  const update = useUpdateMerchant();
  const addAlias = useAddAlias();
  const removeAlias = useRemoveAlias();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [aliasInput, setAliasInput] = useState('');
  const [aliases, setAliases] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const editing = merchant !== undefined;

  const fail = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : t('common.error.generic'));

  const reset = () => {
    setName(merchant?.name ?? initialName ?? '');
    setCategoryId(merchant?.defaultCategory?.id ?? '');
    setAliasInput('');
    setAliases([]);
    setError(null);
  };

  const submit = () => {
    setError(null);
    if (merchant) {
      update.mutate(
        { id: merchant.id, name: name.trim(), defaultCategoryId: categoryId || null },
        { onSuccess: () => setOpen(false), onError: fail },
      );
    } else {
      create.mutate(
        { name: name.trim(), defaultCategoryId: categoryId || null, aliases },
        { onSuccess: () => setOpen(false), onError: fail },
      );
    }
  };

  const addAliasValue = () => {
    const value = aliasInput.trim();
    if (!value) return;
    if (merchant) {
      addAlias.mutate(
        { id: merchant.id, alias: value },
        { onSuccess: () => setAliasInput(''), onError: fail },
      );
    } else if (!aliases.includes(value)) {
      setAliases([...aliases, value]);
      setAliasInput('');
    }
  };

  // While editing, aliases come from the server so adding/removing is applied immediately.
  const shownAliases = merchant ? merchant.aliases : aliases.map((alias) => ({ id: alias, alias }));
  const pending = create.isPending || update.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby="merchant-description">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('merch.dialog.editTitle') : t('merch.dialog.newTitle')}
          </DialogTitle>
          <DialogDescription id="merchant-description">
            {t('merch.dialog.description')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {error && <Alert variant="error">{error}</Alert>}
          <Field id="merch-name" label={t('merch.field.name')}>
            <Input id="merch-name" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field
            id="merch-category"
            label={t('merch.field.category')}
            hint={t('merch.field.categoryHint')}
          >
            <CategorySelect
              id="merch-category"
              categories={categories.data ?? []}
              noneLabel={t('merch.field.noCategory')}
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-2">
            <Field
              id="merch-alias"
              label={t('merch.field.aliases')}
              hint={t('merch.field.aliasesHint')}
            >
              <div className="flex gap-2">
                <Input
                  id="merch-alias"
                  value={aliasInput}
                  onChange={(event) => setAliasInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addAliasValue();
                    }
                  }}
                />
                <Button type="button" variant="secondary" onClick={addAliasValue}>
                  {t('merch.alias.add')}
                </Button>
              </div>
            </Field>
            {shownAliases.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {shownAliases.map((entry) => (
                  <li key={entry.id}>
                    <Badge variant="secondary" className="gap-1">
                      {entry.alias}
                      <button
                        type="button"
                        aria-label={t('merch.alias.remove', { alias: entry.alias })}
                        className="rounded-full outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() =>
                          merchant
                            ? removeAlias.mutate(
                                { id: merchant.id, aliasId: entry.id },
                                { onError: fail },
                              )
                            : setAliases(aliases.filter((alias) => alias !== entry.alias))
                        }
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending || name.trim().length < 2}>
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {editing ? t('common.save') : t('common.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteMerchant({ merchant }: { merchant: MerchantDto }) {
  const { t } = useI18n();
  const remove = useDeleteMerchant();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('merch.delete.aria', { name: merchant.name })}
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('merch.delete.title', { name: merchant.name })}
        description={t('merch.delete.description')}
        confirmLabel={t('common.delete')}
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate(merchant.id, { onSuccess: () => setOpen(false) })}
      />
    </>
  );
}

function Suggestions({ canManage }: { canManage: boolean }) {
  const { t } = useI18n();
  const query = useMerchantSuggestions(canManage);
  if (!canManage || !query.data || query.data.length === 0) return null;
  return (
    <Card className="gap-3 p-4">
      <div>
        <h3 className="text-sm font-semibold">{t('merch.suggestions.title')}</h3>
        <p className="text-xs text-muted-foreground">{t('merch.suggestions.description')}</p>
      </div>
      <ul className="divide-y">
        {query.data.slice(0, 8).map((suggestion) => (
          <li key={suggestion.key} className="flex items-center gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate" title={suggestion.example}>
              {titleCase(suggestion.key)}
            </span>
            <span className="text-xs text-muted-foreground tabular">
              {t('cat.transactions', { count: suggestion.transactionCount })}
            </span>
            <MerchantDialog
              initialName={titleCase(suggestion.key)}
              trigger={
                <Button size="sm" variant="outline">
                  <Plus aria-hidden="true" /> {t('merch.suggestions.create')}
                </Button>
              }
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function MerchantsTab({ canManage }: { canManage: boolean }) {
  const { t, categoryName } = useI18n();
  const query = useMerchants();
  if (query.isPending) return <LoadingRows rows={4} />;
  if (query.isError) {
    return <ErrorState message={t('merch.error.load')} onRetry={() => void query.refetch()} />;
  }
  const merchants = query.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('merch.intro')}</p>
        {canManage && (
          <MerchantDialog
            trigger={
              <Button>
                <Plus aria-hidden="true" /> {t('merch.add')}
              </Button>
            }
          />
        )}
      </div>

      <Suggestions canManage={canManage} />

      {merchants.length === 0 ? (
        <EmptyState
          icon={Plus}
          title={t('merch.empty.title')}
          description={t('merch.empty.description')}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[36rem] text-sm">
            <caption className="sr-only">{t('merch.table.caption')}</caption>
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('merch.table.name')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('merch.table.category')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('merch.table.aliases')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t('merch.table.transactions')}
                </th>
                {canManage && <th scope="col" className="w-24 px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {merchants.map((merchant) => (
                <tr key={merchant.id}>
                  <td className="px-3 py-2 font-medium">{merchant.name}</td>
                  <td className="px-3 py-2">
                    {merchant.defaultCategory ? (
                      categoryName(merchant.defaultCategory.name)
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {merchant.aliases.map((a) => a.alias).join(', ') || '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular">{merchant.transactionCount}</td>
                  {canManage && (
                    <td className="px-3 py-2">
                      <span className="flex justify-end">
                        <MerchantDialog
                          merchant={merchant}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t('merch.edit.aria', { name: merchant.name })}
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                          }
                        />
                        <DeleteMerchant merchant={merchant} />
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
