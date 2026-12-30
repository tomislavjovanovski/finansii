import type { TransferDto, TransferLegDto } from '@finansii/shared';
import { ArrowRight, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api';
import { formatIsoDate, formatMoney } from '@/lib/format';
import {
  useConfirmTransfer,
  useDetectTransfers,
  useDismissTransfer,
  useTransfers,
} from './queries';

function Leg({ leg, label }: { leg: TransferLegDto; label: string }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="truncate font-medium" title={leg.description}>
        {leg.accountName}
      </p>
      <p className="truncate text-xs text-muted-foreground">
        {formatIsoDate(leg.transactionDate)} · {leg.description}
      </p>
      <p className="tabular text-sm">
        {formatMoney({ amount: leg.amount.amount, currency: leg.amount.currency as never })}
      </p>
    </div>
  );
}

function TransferCard({ link, canWrite }: { link: TransferDto; canWrite: boolean }) {
  const { t } = useI18n();
  const confirm = useConfirmTransfer();
  const dismiss = useDismissTransfer();
  const [error, setError] = useState<string | null>(null);
  const fail = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : t('common.error.generic'));
  const suggested = link.status === 'SUGGESTED';

  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={suggested ? 'demo' : 'secondary'}>
          {t(`transfers.status.${link.status}`)}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {t('transfers.confidence', { value: link.confidence })} · {link.reason}
        </span>
      </div>
      {link.isConversion && link.rate && (
        <p className="text-xs text-muted-foreground">
          {t('transfers.conversion', {
            from: link.from.amount.currency,
            to: link.to.amount.currency,
            rate: link.rate,
          })}
        </p>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Leg leg={link.from} label={t('transfers.from')} />
        <ArrowRight
          className="hidden size-4 shrink-0 text-muted-foreground sm:block"
          aria-hidden="true"
        />
        <Leg leg={link.to} label={t('transfers.to')} />
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      {canWrite && (
        <div className="flex justify-end gap-2">
          {suggested ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={dismiss.isPending}
                onClick={() => dismiss.mutate(link.id, { onError: fail })}
              >
                {t('transfers.reject')}
              </Button>
              <Button
                size="sm"
                disabled={confirm.isPending}
                onClick={() => confirm.mutate(link.id, { onError: fail })}
              >
                {confirm.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                {t('transfers.confirm')}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={dismiss.isPending}
              onClick={() => dismiss.mutate(link.id, { onError: fail })}
            >
              {t('transfers.unlink')}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

export function TransfersPanel({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<'SUGGESTED' | 'CONFIRMED' | ''>('');
  const [page, setPage] = useState(1);
  const query = useTransfers(status || undefined, page);
  const detect = useDetectTransfers();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('transfers.intro')}</p>
        <div className="flex items-center gap-2">
          <label htmlFor="transfer-status" className="sr-only">
            {t('transfers.filter')}
          </label>
          <Select
            id="transfer-status"
            className="w-40"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as typeof status);
              setPage(1);
            }}
          >
            <option value="">{t('transfers.filter.all')}</option>
            <option value="SUGGESTED">{t('transfers.status.SUGGESTED')}</option>
            <option value="CONFIRMED">{t('transfers.status.CONFIRMED')}</option>
          </Select>
          {canWrite && (
            <Button
              variant="outline"
              disabled={detect.isPending}
              onClick={() => {
                setMessage(null);
                detect.mutate(undefined, {
                  onSuccess: (result) =>
                    setMessage(
                      result.confirmed + result.suggested + result.ambiguous === 0
                        ? t('transfers.detectedNone')
                        : t('transfers.detected', {
                            confirmed: result.confirmed,
                            suggested: result.suggested,
                            conversions: result.conversions,
                            ambiguous: result.ambiguous,
                          }),
                    ),
                  onError: (err) =>
                    setMessage(err instanceof ApiError ? err.message : t('common.error.generic')),
                });
              }}
            >
              {detect.isPending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Search aria-hidden="true" />
              )}
              {t('transfers.detect')}
            </Button>
          )}
        </div>
      </div>

      {message && <Alert variant="info">{message}</Alert>}

      {query.isPending && <LoadingRows rows={3} />}
      {query.isError && (
        <ErrorState message={t('transfers.error.load')} onRetry={() => void query.refetch()} />
      )}
      {query.data && query.data.total === 0 && (
        <EmptyState
          icon={ArrowRight}
          title={t('transfers.empty.title')}
          description={t('transfers.empty.description')}
        />
      )}
      {query.data && query.data.total > 0 && (
        <>
          <div className="flex flex-col gap-3">
            {query.data.data.map((link) => (
              <TransferCard key={link.id} link={link} canWrite={canWrite} />
            ))}
          </div>
          <Pagination
            page={query.data.page}
            pageSize={query.data.pageSize}
            total={query.data.total}
            label={t('transfers.paginationLabel')}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
