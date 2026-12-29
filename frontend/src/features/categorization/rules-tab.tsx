import type { RuleDto } from '@finansii/shared';
import { Loader2, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { RuleDialog } from './rule-dialog';
import { useApplyRules, useBuiltinRules, useDeleteRule, useRules, useUpdateRule } from './queries';

function ruleCondition(rule: RuleDto, t: ReturnType<typeof useI18n>['t']): string {
  return t('rules.condition', {
    field: t(`rules.matchField.${rule.matchField}`),
    type: t(`rules.matchType.${rule.matchType}`),
    pattern: rule.pattern,
  });
}

function ApplyRules() {
  const { t } = useI18n();
  const apply = useApplyRules();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<'uncategorized' | 'automatic'>('uncategorized');
  const [done, setDone] = useState<number | null>(null);

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setDone(null);
          setOpen(true);
        }}
      >
        <Play aria-hidden="true" /> {t('rules.apply.button')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('rules.apply.title')}
        description={t('rules.apply.description')}
        confirmLabel={t('rules.apply.confirm')}
        pending={apply.isPending}
        onConfirm={() =>
          apply.mutate({ scope }, { onSuccess: (result) => setDone(result.changed) })
        }
      >
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="sr-only">{t('rules.apply.scope')}</legend>
          {(['uncategorized', 'automatic'] as const).map((value) => (
            <label key={value} className="flex items-start gap-2">
              <input
                type="radio"
                name="apply-scope"
                className="mt-0.5 accent-primary"
                checked={scope === value}
                onChange={() => setScope(value)}
              />
              <span>
                <span className="font-medium">{t(`rules.apply.scope.${value}`)}</span>
                <span className="block text-xs text-muted-foreground">
                  {t(`rules.apply.scope.${value}.hint`)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">{t('rules.apply.manualSafe')}</p>
        {done !== null && (
          <Alert variant="success">{t('rules.apply.result', { count: done })}</Alert>
        )}
      </ConfirmDialog>
    </>
  );
}

function ActiveToggle({ rule }: { rule: RuleDto }) {
  const { t } = useI18n();
  const update = useUpdateRule();
  return (
    <label className="inline-flex items-center gap-2 text-xs">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={rule.isActive}
        disabled={update.isPending}
        aria-label={t('rules.active.aria', { name: rule.name })}
        onChange={(event) => update.mutate({ id: rule.id, isActive: event.target.checked })}
      />
      {update.isPending && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
    </label>
  );
}

function DeleteRule({ rule }: { rule: RuleDto }) {
  const { t } = useI18n();
  const remove = useDeleteRule();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('rules.delete.aria', { name: rule.name })}
        onClick={() => setOpen(true)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('rules.delete.title', { name: rule.name })}
        description={t('rules.delete.description')}
        confirmLabel={t('common.delete')}
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate(rule.id, { onSuccess: () => setOpen(false) })}
      />
    </>
  );
}

function BuiltinRules() {
  const { t, categoryName } = useI18n();
  const query = useBuiltinRules();
  if (!query.data) return null;
  return (
    <Card className="gap-3 p-4">
      <div>
        <h3 className="text-sm font-semibold">{t('rules.builtin.title')}</h3>
        <p className="text-xs text-muted-foreground">{t('rules.builtin.description')}</p>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {query.data.map((entry) => (
          <li key={entry.key} className="rounded-md border p-3 text-sm">
            <details>
              <summary className="flex cursor-pointer items-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="font-medium">{categoryName(entry.categoryName)}</span>
                <Badge variant="secondary">{entry.confidence}%</Badge>
                <span className="ml-auto text-xs text-muted-foreground">
                  {t('rules.builtin.words', { count: entry.terms.length })}
                </span>
              </summary>
              <p className="mt-2 text-xs text-muted-foreground">
                {entry.label}
                {entry.direction !== 'ANY' ? ` · ${t(`rules.direction.${entry.direction}`)}` : ''}
              </p>
              <p className="mt-1 text-xs break-words">{entry.terms.join(', ')}</p>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function RulesTab({ canManage }: { canManage: boolean }) {
  const { t, categoryName } = useI18n();
  const query = useRules();
  if (query.isPending) return <LoadingRows rows={4} />;
  if (query.isError) {
    return <ErrorState message={t('rules.error.load')} onRetry={() => void query.refetch()} />;
  }
  const rules = query.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('rules.intro')}</p>
        {canManage && (
          <div className="flex gap-2">
            <ApplyRules />
            <RuleDialog
              trigger={
                <Button>
                  <Plus aria-hidden="true" /> {t('rules.add')}
                </Button>
              }
            />
          </div>
        )}
      </div>

      {rules.length === 0 ? (
        <EmptyState
          icon={Plus}
          title={t('rules.empty.title')}
          description={t('rules.empty.description')}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[44rem] text-sm">
            <caption className="sr-only">{t('rules.table.caption')}</caption>
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('rules.table.priority')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('rules.table.rule')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('rules.table.category')}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t('rules.table.matches')}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t('rules.table.active')}
                </th>
                {canManage && <th scope="col" className="w-24 px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rules.map((rule) => (
                <tr key={rule.id} className={rule.isActive ? '' : 'opacity-60'}>
                  <td className="px-3 py-2 tabular">{rule.priority}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium">{rule.name}</p>
                    <p className="text-xs text-muted-foreground">{ruleCondition(rule, t)}</p>
                  </td>
                  <td className="px-3 py-2">
                    {categoryName(rule.category.name)}
                    <span className="ml-1 text-xs text-muted-foreground">· {rule.confidence}%</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular">{rule.matchedCount}</td>
                  <td className="px-3 py-2">
                    {canManage ? (
                      <ActiveToggle rule={rule} />
                    ) : (
                      t(rule.isActive ? 'common.yes' : 'common.no')
                    )}
                  </td>
                  {canManage && (
                    <td className="px-3 py-2">
                      <span className="flex justify-end">
                        <RuleDialog
                          rule={rule}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t('rules.edit.aria', { name: rule.name })}
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                          }
                        />
                        <DeleteRule rule={rule} />
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BuiltinRules />
    </div>
  );
}
