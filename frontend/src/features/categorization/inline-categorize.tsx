import type { TransactionDto } from '@finansii/shared';
import { useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { CategorySelect } from './category-select';
import { learnKeyword } from './labels';
import { useCategories, useSetCategory } from './queries';

/**
 * A one-step "map this" dropdown for an uncategorized transaction. Choosing a category sets it and learns
 * the keyword, so every similar transaction (now and in future imports) follows without more clicks.
 */
export function InlineCategorize({ tx }: { tx: TransactionDto }) {
  const { t } = useI18n();
  const categories = useCategories();
  const setCategory = useSetCategory();
  const [failed, setFailed] = useState(false);
  const keyword = learnKeyword(tx.counterpartyName ?? tx.description);

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`inline-${tx.id}`} className="sr-only">
        {t('txcat.change.aria', { description: tx.description })}
      </label>
      <CategorySelect
        id={`inline-${tx.id}`}
        className="h-8 min-w-40 text-xs"
        categories={categories.data ?? []}
        noneLabel={t('txcat.inline.choose')}
        value=""
        disabled={setCategory.isPending}
        onChange={(event) => {
          if (!event.target.value) return;
          setFailed(false);
          setCategory.mutate(
            {
              id: tx.id,
              categoryId: event.target.value,
              ...(keyword.length >= 3
                ? {
                    createRule: {
                      pattern: keyword,
                      matchField: 'ANY' as const,
                      matchType: 'CONTAINS' as const,
                      priority: 100,
                      applyToExisting: true,
                    },
                  }
                : {}),
            },
            { onError: () => setFailed(true) },
          );
        }}
      />
      {failed && <span className="text-xs text-destructive">{t('common.error.generic')}</span>}
      {keyword.length >= 3 && (
        <span className="text-[0.65rem] text-muted-foreground">
          {t('txcat.inline.learns', { keyword })}
        </span>
      )}
    </div>
  );
}
