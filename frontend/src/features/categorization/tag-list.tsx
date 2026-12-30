import type { BuiltinRuleDto, CategoryDto, RuleDto } from '@finansii/shared';
import { Loader2, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { useApplyGroup, useDeleteRule } from './queries';

/** A tag is a rule that matches its keyword anywhere in a transaction's text. */
export function isTagRule(rule: RuleDto): boolean {
  return rule.matchField === 'ANY' && rule.matchType === 'CONTAINS' && rule.direction === 'ANY';
}

const COLLAPSED = 6;

/**
 * The keywords that file transactions under a category. Yours (learned or typed) can be removed; the built-in
 * ones are shown read-only. Adding a tag categorizes every matching transaction and any future import.
 */
export function TagList({
  category,
  tags,
  builtin,
  canManage,
}: {
  category: CategoryDto;
  tags: RuleDto[];
  builtin: BuiltinRuleDto[];
  canManage: boolean;
}) {
  const { t, categoryName } = useI18n();
  const remove = useDeleteRule();
  const add = useApplyGroup();
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const builtinTerms = builtin
    .filter((entry) => entry.categoryName === category.name)
    .flatMap((entry) => entry.terms);
  const all = [
    ...tags.map((rule) => ({
      id: rule.id,
      text: rule.pattern,
      own: true,
      count: rule.matchedCount,
    })),
    ...builtinTerms.map((term) => ({ id: `b-${term}`, text: term, own: false, count: 0 })),
  ];
  const shown = expanded ? all : all.slice(0, COLLAPSED);
  if (all.length === 0 && !canManage) return null;

  const submit = () => {
    const keyword = value.trim();
    if (keyword.length < 3) {
      setMessage(t('tags.tooShort'));
      return;
    }
    setMessage(null);
    add.mutate(
      { key: keyword, categoryId: category.id },
      {
        onSuccess: (result) => {
          setValue('');
          setAdding(false);
          setMessage(t('tags.added', { count: result.applied }));
        },
        onError: (error) =>
          setMessage(error instanceof ApiError ? error.message : t('common.error.generic')),
      },
    );
  };

  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <ul
        className="flex flex-wrap items-center gap-1"
        aria-label={t('tags.label', { name: categoryName(category.name) })}
      >
        {shown.map((tag) => (
          <li key={tag.id}>
            <Badge
              variant={tag.own ? 'default' : 'secondary'}
              className="gap-1 px-1.5 py-0 text-[0.7rem] font-normal"
              title={tag.own ? t('tags.ownTitle', { count: tag.count }) : t('tags.builtinTitle')}
            >
              {tag.text}
              {tag.own && canManage && (
                <button
                  type="button"
                  className="rounded-full outline-none hover:opacity-70 focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={t('tags.remove', { tag: tag.text })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(tag.id)}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              )}
            </Badge>
          </li>
        ))}
        {all.length > COLLAPSED && (
          <li>
            <button
              type="button"
              className="text-[0.7rem] text-muted-foreground underline-offset-2 hover:underline"
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? t('tags.less') : t('tags.more', { count: all.length - COLLAPSED })}
            </button>
          </li>
        )}
        {canManage && !adding && (
          <li>
            <button
              type="button"
              className="inline-flex items-center gap-0.5 rounded-full border border-dashed px-1.5 text-[0.7rem] text-muted-foreground hover:bg-accent"
              onClick={() => setAdding(true)}
              aria-label={t('tags.add', { name: categoryName(category.name) })}
            >
              <Plus className="size-3" aria-hidden="true" /> {t('tags.addShort')}
            </button>
          </li>
        )}
      </ul>
      {adding && (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Input
            autoFocus
            className="h-7 max-w-48 text-xs"
            placeholder={t('tags.placeholder')}
            aria-label={t('tags.add', { name: categoryName(category.name) })}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setAdding(false);
            }}
          />
          <button
            type="submit"
            disabled={add.isPending}
            className="text-xs font-medium text-primary hover:underline"
          >
            {add.isPending ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              t('tags.save')
            )}
          </button>
        </form>
      )}
      {message && (
        <p className="text-[0.7rem] text-muted-foreground" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
