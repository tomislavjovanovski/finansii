import { CATEGORY_KINDS, type CategoryDto, type CategoryKind } from '@finansii/shared';
import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { Select } from '@/components/ui/select';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { useCategories, useCreateCategory, useUpdateCategory } from './queries';

export function CategoryDialog({
  trigger,
  category,
  defaultParentId,
}: {
  trigger: ReactNode;
  category?: CategoryDto;
  defaultParentId?: string;
}) {
  const { t, categoryName } = useI18n();
  const categories = useCategories();
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>('EXPENSE');
  const [parentId, setParentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const editing = category !== undefined;

  const reset = () => {
    setName(category ? categoryName(category.name) : '');
    setKind(category?.kind ?? 'EXPENSE');
    setParentId(category?.parentId ?? defaultParentId ?? '');
    setError(null);
  };

  const submit = () => {
    setError(null);
    const done = {
      onSuccess: () => setOpen(false),
      onError: (err: unknown) =>
        setError(err instanceof ApiError ? err.message : t('common.error.generic')),
    };
    // A default category keeps its stored (English) name unless the user typed a different one.
    const unchanged = category && name === categoryName(category.name);
    if (category) {
      update.mutate(
        {
          id: category.id,
          ...(unchanged ? {} : { name: name.trim() }),
          kind,
          parentId: parentId || null,
        },
        done,
      );
    } else {
      create.mutate({ name: name.trim(), kind, ...(parentId ? { parentId } : {}) }, done);
    }
  };

  const topLevel = (categories.data ?? []).filter(
    (c) => c.parentId === null && c.id !== category?.id,
  );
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
      <DialogContent aria-describedby="category-description">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('cat.dialog.editTitle') : t('cat.dialog.newTitle')}
          </DialogTitle>
          <DialogDescription id="category-description">
            {t('cat.dialog.description')}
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
          <Field id="cat-name" label={t('cat.field.name')}>
            <Input id="cat-name" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="cat-kind" label={t('cat.field.kind')}>
              <Select
                id="cat-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value as CategoryKind)}
              >
                {CATEGORY_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`cat.kind.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="cat-parent" label={t('cat.field.parent')} hint={t('cat.field.parentHint')}>
              <Select
                id="cat-parent"
                value={parentId}
                onChange={(event) => setParentId(event.target.value)}
              >
                <option value="">{t('cat.field.noParent')}</option>
                {topLevel.map((parent) => (
                  <option key={parent.id} value={parent.id}>
                    {categoryName(parent.name)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending || name.trim().length === 0}>
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {editing ? t('common.save') : t('common.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
