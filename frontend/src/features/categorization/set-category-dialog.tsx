import type { TransactionDto } from '@finansii/shared';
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
import { stripLeadingCityText } from './labels';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { CategorySelect } from './category-select';
import { RulePreview } from './rule-dialog';
import { useCategories, useSetCategory } from './queries';

/** A sensible starting keyword for "same kind of transactions": the merchant/counterparty text without city or numbers. */
function suggestPattern(tx: TransactionDto): string {
  return stripLeadingCityText(tx.counterpartyName ?? tx.description).slice(0, 40);
}

/**
 * Manual correction. The choice is locked (automatic categorization never overwrites it) and, optionally,
 * becomes a rule so the same kind of transaction is categorized the same way from now on.
 */
export function SetCategoryDialog({ tx, trigger }: { tx: TransactionDto; trigger: ReactNode }) {
  const { t, categoryName } = useI18n();
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [makeRule, setMakeRule] = useState(false);
  const [pattern, setPattern] = useState('');
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<number | null>(null);
  const categories = useCategories();
  const setCategory = useSetCategory();

  const reset = () => {
    setCategoryId(tx.category?.id ?? '');
    setMakeRule(false);
    setPattern(suggestPattern(tx));
    setApplyToExisting(true);
    setError(null);
    setResult(null);
  };

  const submit = () => {
    setError(null);
    setCategory.mutate(
      {
        id: tx.id,
        categoryId: categoryId || null,
        ...(makeRule && categoryId
          ? {
              createRule: {
                pattern: pattern.trim(),
                matchField: 'DESCRIPTION' as const,
                matchType: 'CONTAINS' as const,
                priority: 100,
                applyToExisting,
              },
            }
          : {}),
      },
      {
        onSuccess: (data) => {
          if (data.rule && data.appliedToOthers > 0) setResult(data.appliedToOthers);
          else setOpen(false);
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : t('common.error.generic')),
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby="setcat-description">
        <DialogHeader>
          <DialogTitle>{t('setcat.title')}</DialogTitle>
          <DialogDescription id="setcat-description" className="truncate">
            {tx.description}
          </DialogDescription>
        </DialogHeader>

        {result !== null ? (
          <div className="flex flex-col gap-4">
            <Alert variant="success">{t('setcat.applied', { count: result })}</Alert>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>{t('common.close')}</Button>
            </div>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {error && <Alert variant="error">{error}</Alert>}
            {tx.categoryExplanation && tx.categorySource !== 'MANUAL' && (
              <p className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
                {t('setcat.currentReason', { reason: tx.categoryExplanation })}
              </p>
            )}
            <Field id="setcat-category" label={t('setcat.category')}>
              <CategorySelect
                id="setcat-category"
                categories={categories.data ?? []}
                noneLabel={t('setcat.none')}
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              />
            </Field>

            {categoryId && (
              <div className="flex flex-col gap-3 rounded-md border p-3">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    checked={makeRule}
                    onChange={(event) => setMakeRule(event.target.checked)}
                  />
                  <span>
                    <span className="font-medium">{t('setcat.makeRule')}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t('setcat.makeRuleHint')}
                    </span>
                  </span>
                </label>
                {makeRule && (
                  <>
                    <Field
                      id="setcat-pattern"
                      label={t('setcat.pattern')}
                      hint={t('setcat.patternHint')}
                    >
                      <Input
                        id="setcat-pattern"
                        autoComplete="off"
                        value={pattern}
                        onChange={(event) => setPattern(event.target.value)}
                      />
                    </Field>
                    <RulePreview
                      pattern={pattern}
                      matchField="DESCRIPTION"
                      matchType="CONTAINS"
                      direction="ANY"
                    />
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={applyToExisting}
                        onChange={(event) => setApplyToExisting(event.target.checked)}
                      />
                      {t('setcat.applyExisting')}
                    </label>
                  </>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {t('setcat.lockNote', {
                name: categoryId
                  ? categoryName(categories.data?.find((c) => c.id === categoryId)?.name ?? '')
                  : t('setcat.none'),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={setCategory.isPending || (makeRule && pattern.trim().length < 3)}
              >
                {setCategory.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                {t('common.save')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
