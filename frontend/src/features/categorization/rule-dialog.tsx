import {
  RULE_DIRECTIONS,
  RULE_MATCH_FIELDS,
  RULE_MATCH_TYPES,
  createRuleSchema,
  type CreateRuleInput,
  type RuleDto,
  type RulePreviewDto,
} from '@finansii/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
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
import { applyApiError } from '@/lib/form-errors';
import { formatIsoDate } from '@/lib/format';
import { CategorySelect } from './category-select';
import { useCategories, useCreateRule, usePreviewRule, useUpdateRule } from './queries';

type FormValues = z.input<typeof createRuleSchema>;

const DEFAULTS: FormValues = {
  name: '',
  matchField: 'DESCRIPTION',
  matchType: 'CONTAINS',
  pattern: '',
  direction: 'ANY',
  categoryId: '',
  priority: 100,
  confidence: 90,
  isActive: true,
};

/** Live "how many existing transactions would this rule change?" so a rule is never saved blind. */
export function RulePreview({
  pattern,
  matchField,
  matchType,
  direction,
}: Pick<CreateRuleInput, 'pattern' | 'matchField' | 'matchType' | 'direction'>) {
  const { t } = useI18n();
  const { mutate } = usePreviewRule();
  // The result is kept with the inputs it was computed for, so a stale answer is never shown for new input.
  const key = JSON.stringify([pattern.trim(), matchField, matchType, direction]);
  const [result, setResult] = useState<{ key: string; data: RulePreviewDto } | null>(null);

  useEffect(() => {
    if (pattern.trim().length < 3) return;
    const timer = setTimeout(() => {
      mutate(
        { pattern: pattern.trim(), matchField, matchType, direction },
        { onSuccess: (data) => setResult({ key, data }) },
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [key, pattern, matchField, matchType, direction, mutate]);

  const data = result?.key === key ? result.data : null;
  if (pattern.trim().length < 3) {
    return <p className="text-xs text-muted-foreground">{t('rules.preview.tooShort')}</p>;
  }
  if (!data) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" /> {t('rules.preview.loading')}
      </p>
    );
  }
  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm" role="status">
      <p className="font-medium">{t('rules.preview.count', { count: data.matchCount })}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{t('rules.preview.scope')}</p>
      {data.samples.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs">
          {data.samples.map((sample) => (
            <li key={sample.id} className="flex justify-between gap-3">
              <span className="truncate">
                {formatIsoDate(sample.transactionDate)} · {sample.description}
              </span>
              <span className="tabular shrink-0">
                {sample.amount} {sample.currency}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RuleDialog({
  trigger,
  rule,
  initial,
}: {
  trigger: ReactNode;
  rule?: RuleDto;
  initial?: Partial<FormValues>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const categories = useCategories();
  const create = useCreateRule();
  const update = useUpdateRule();
  const editing = rule !== undefined;
  const {
    register,
    handleSubmit,
    setError,
    reset,
    control,
    formState: { errors },
  } = useForm<FormValues, unknown, CreateRuleInput>({
    resolver: zodResolver(createRuleSchema),
    defaultValues: DEFAULTS,
  });

  const initialValues = (): FormValues =>
    rule
      ? {
          name: rule.name,
          matchField: rule.matchField,
          matchType: rule.matchType,
          pattern: rule.pattern,
          direction: rule.direction,
          categoryId: rule.category.id,
          merchantId: rule.merchant?.id ?? null,
          priority: rule.priority,
          confidence: rule.confidence,
          isActive: rule.isActive,
        }
      : { ...DEFAULTS, ...initial };

  const [pattern, matchField, matchType, direction] = useWatch({
    control,
    name: ['pattern', 'matchField', 'matchType', 'direction'],
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const done = {
      onSuccess: () => setOpen(false),
      onError: (error: unknown) => setFormError(applyApiError(error, setError)),
    };
    if (rule) update.mutate({ id: rule.id, ...values }, done);
    else create.mutate(values, done);
  });
  const pending = create.isPending || update.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setFormError(null);
        if (next) reset(initialValues());
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby="rule-description" className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('rules.dialog.editTitle') : t('rules.dialog.newTitle')}
          </DialogTitle>
          <DialogDescription id="rule-description">
            {t('rules.dialog.description')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {formError && <Alert variant="error">{formError}</Alert>}
          <Field id="rule-name" label={t('rules.field.name')} error={errors.name?.message}>
            <Input id="rule-name" {...register('name')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="rule-field" label={t('rules.field.matchField')}>
              <Select id="rule-field" {...register('matchField')}>
                {RULE_MATCH_FIELDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`rules.matchField.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="rule-type" label={t('rules.field.matchType')}>
              <Select id="rule-type" {...register('matchType')}>
                {RULE_MATCH_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {t(`rules.matchType.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="rule-direction" label={t('rules.field.direction')}>
              <Select id="rule-direction" {...register('direction')}>
                {RULE_DIRECTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`rules.direction.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field
            id="rule-pattern"
            label={t('rules.field.pattern')}
            hint={t('rules.field.patternHint')}
            error={errors.pattern?.message}
          >
            <Input id="rule-pattern" autoComplete="off" {...register('pattern')} />
          </Field>
          <RulePreview
            pattern={pattern}
            matchField={matchField ?? 'DESCRIPTION'}
            matchType={matchType ?? 'CONTAINS'}
            direction={direction ?? 'ANY'}
          />
          <Field
            id="rule-category"
            label={t('rules.field.category')}
            error={errors.categoryId?.message}
          >
            <CategorySelect
              id="rule-category"
              categories={categories.data ?? []}
              noneLabel={t('rules.field.chooseCategory')}
              {...register('categoryId')}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="rule-priority"
              label={t('rules.field.priority')}
              hint={t('rules.field.priorityHint')}
              error={errors.priority?.message}
            >
              <Input
                id="rule-priority"
                type="number"
                {...register('priority', { valueAsNumber: true })}
              />
            </Field>
            <Field
              id="rule-confidence"
              label={t('rules.field.confidence')}
              hint={t('rules.field.confidenceHint')}
              error={errors.confidence?.message}
            >
              <Input
                id="rule-confidence"
                type="number"
                {...register('confidence', { valueAsNumber: true })}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" {...register('isActive')} />
            {t('rules.field.active')}
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {editing ? t('common.save') : t('rules.dialog.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
