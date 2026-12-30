import type { ReviewGroupDto } from '@finansii/shared';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingRows } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { formatAmount } from '@/lib/format';
import { CategorySelect } from './category-select';
import { useApplyGroup, useCategories, useReviewGroups } from './queries';

function GroupRow({
  group,
  canWrite,
  onDone,
}: {
  group: ReviewGroupDto;
  canWrite: boolean;
  onDone: (text: string) => void;
}) {
  const { t, categoryName } = useI18n();
  const categories = useCategories();
  const apply = useApplyGroup();
  const [choice, setChoice] = useState(group.suggestion?.categoryId ?? '');
  const [error, setError] = useState<string | null>(null);

  // `mutateAsync` (not per-call callbacks): the row unmounts as soon as the list refreshes, which would
  // silently cancel a callback passed to `mutate`.
  const submit = async () => {
    setError(null);
    try {
      const result = await apply.mutateAsync({ key: group.key, categoryId: choice });
      onDone(
        t('review.done', {
          key: group.key,
          category: categoryName(
            categories.data?.find((category) => category.id === choice)?.name ?? '',
          ),
          count: result.applied,
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('common.error.generic'));
    }
  };

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium" title={group.example}>
            {group.example}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('review.count', { count: group.count })} ·{' '}
            {formatAmount(group.total, group.currency)}
          </p>
        </div>
        {group.suggestion && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3" aria-hidden="true" />
            {t('review.suggested', {
              name: categoryName(group.suggestion.name),
              count: group.suggestion.count,
            })}
          </span>
        )}
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`grp-${group.key}`} className="sr-only">
            {t('review.chooseFor', { name: group.example })}
          </label>
          <CategorySelect
            id={`grp-${group.key}`}
            className="max-w-xs"
            categories={categories.data ?? []}
            noneLabel={t('review.choose')}
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
          />
          <Button size="sm" disabled={!choice || apply.isPending} onClick={() => void submit()}>
            {apply.isPending ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            {t('review.apply')}
          </Button>
        </div>
      )}
      {error && <Alert variant="error">{error}</Alert>}
    </li>
  );
}

/**
 * Similar unresolved transactions, grouped. Choosing a category maps the whole group and teaches the app:
 * the shared text becomes a tag of that category, so future transactions with it are categorized by themselves.
 */
export function ReviewGroups({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const query = useReviewGroups();
  const [done, setDone] = useState<string | null>(null);

  if (query.isPending) return <LoadingRows rows={3} />;
  if (query.isError) {
    return <ErrorState message={t('review.error')} onRetry={() => void query.refetch()} />;
  }
  if (query.data.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('review.description')}</p>
      {done && <Alert variant="success">{done}</Alert>}
      <ul className="divide-y">
        {query.data.slice(0, 12).map((group) => (
          <GroupRow
            key={`${group.currency}-${group.key}`}
            group={group}
            canWrite={canWrite}
            onDone={setDone}
          />
        ))}
      </ul>
      {query.data.length > 12 && (
        <p className="text-xs text-muted-foreground">
          {t('review.more', { count: query.data.length - 12 })}
        </p>
      )}
    </div>
  );
}
