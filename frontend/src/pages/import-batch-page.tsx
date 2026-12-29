import type { ImportBatchDto, ImportRowDecision } from '@finansii/shared';
import { ArrowLeft, CheckCircle2, FileSpreadsheet, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Pagination } from '@/components/ui/pagination';
import { ErrorState, LoadingRows } from '@/components/ui/states';
import { useActiveMembership } from '@/features/auth/queries';
import { ImportRowsTable } from '@/features/imports/import-rows-table';
import { MappingEditor } from '@/features/imports/mapping-editor';
import {
  useCancelImport,
  useCommitImport,
  useImportBatch,
  useImportRows,
  useResolveRow,
} from '@/features/imports/queries';
import { ApiError } from '@/lib/api';
import { formatDate, formatIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const FILTERS: { value: ImportRowDecision | undefined; label: string }[] = [
  { value: undefined, label: 'All' },
  { value: 'NEW', label: 'New' },
  { value: 'NEEDS_REVIEW', label: 'Needs review' },
  { value: 'DUPLICATE', label: 'Duplicates' },
  { value: 'INVALID', label: 'Invalid' },
];

export function ImportBatchPage() {
  const { id = '' } = useParams();
  const batch = useImportBatch(id);

  if (batch.isPending) return <LoadingRows rows={4} />;
  if (batch.isError || !batch.data) {
    return (
      <ErrorState
        message={
          batch.error instanceof ApiError && batch.error.status === 404
            ? 'This import was not found.'
            : 'The import could not be loaded.'
        }
        onRetry={() => void batch.refetch()}
      />
    );
  }
  return <BatchView batch={batch.data} />;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'bad' | 'warn' }) {
  return (
    <Card className="gap-1 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          'tabular text-2xl font-semibold',
          tone === 'bad' && value > 0 && 'text-destructive',
        )}
      >
        {value}
      </p>
    </Card>
  );
}

function BatchView({ batch }: { batch: ImportBatchDto }) {
  const navigate = useNavigate();
  const membership = useActiveMembership();
  const [decision, setDecision] = useState<ImportRowDecision | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [editingMapping, setEditingMapping] = useState(false);
  const [confirmImport, setConfirmImport] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reimport, setReimport] = useState(false);
  const rows = useImportRows(batch.id, decision, page);
  const resolve = useResolveRow(batch.id);
  const commit = useCommitImport(batch.id);
  const cancel = useCancelImport(batch.id);

  const isPreview = batch.status === 'PREVIEW';
  const needsMapping = isPreview && !batch.mapping;
  const potentialDuplicates = batch.rowsDuplicate + batch.rowsNeedsReview;
  const toImport = batch.rowsValid - batch.rowsDuplicate;
  const canWrite = membership !== null && membership.role !== 'VIEWER';
  const blockedByReview = batch.unresolvedReviewRows > 0;
  const blockedByReimport = batch.fileAlreadyImported && !reimport;
  const canCommit =
    canWrite && isPreview && !needsMapping && !blockedByReview && !blockedByReimport;

  const commitError = commit.error instanceof ApiError ? commit.error.message : null;

  return (
    <>
      <div className="mb-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/imports?tab=history">
            <ArrowLeft aria-hidden="true" /> Import history
          </Link>
        </Button>
      </div>
      <PageHeader
        title={batch.originalFilename}
        description={`Into ${batch.accountName} (${batch.currency}) · ${batch.fileFormat.toUpperCase()}${
          batch.sheetName ? ` · sheet “${batch.sheetName}”` : ''
        } · uploaded ${formatDate(batch.createdAt)}`}
        actions={
          <Badge
            variant={
              batch.status === 'COMMITTED'
                ? 'default'
                : batch.status === 'PREVIEW'
                  ? 'demo'
                  : 'secondary'
            }
          >
            {batch.status === 'PREVIEW'
              ? 'Preview — nothing imported yet'
              : batch.status.charAt(0) + batch.status.slice(1).toLowerCase()}
          </Badge>
        }
      />

      {batch.warnings.map((warning) => (
        <Alert key={warning} variant="warning" className="mb-3">
          {warning}
        </Alert>
      ))}
      {batch.fileAlreadyImported && isPreview && (
        <Alert variant="warning" className="mb-3">
          This exact file was already imported into this account. Rows that are already in your
          records are skipped as duplicates, so importing it again cannot create copies.
        </Alert>
      )}

      {batch.status === 'COMMITTED' && (
        <Card className="mb-4 gap-3 border-success/40">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
            <h2 className="text-base font-semibold">Import complete</h2>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div>
              <dt className="text-muted-foreground">Imported</dt>
              <dd className="tabular text-xl font-semibold">{batch.rowsImported}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Skipped as duplicates</dt>
              <dd className="tabular text-xl font-semibold">{batch.rowsSkippedDuplicate}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Skipped by you</dt>
              <dd className="tabular text-xl font-semibold">{batch.rowsSkippedByUser}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Existing updated</dt>
              <dd className="tabular text-xl font-semibold">{batch.rowsUpdated}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Invalid</dt>
              <dd className="tabular text-xl font-semibold">{batch.rowsInvalid}</dd>
            </div>
          </dl>
          <div className="flex gap-2">
            <Button asChild>
              <Link to="/transactions">View transactions</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/imports">Import another file</Link>
            </Button>
          </div>
        </Card>
      )}

      {batch.status === 'CANCELLED' && (
        <Alert variant="info" className="mb-4">
          <XCircle className="mr-1 inline size-4" aria-hidden="true" /> This import was cancelled.
          Nothing was imported.
        </Alert>
      )}

      {isPreview && (
        <section
          aria-label="Preview summary"
          className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <Stat label="Transactions detected" value={batch.rowsDetected} />
          <Stat label="Valid" value={batch.rowsValid} />
          <Stat label="Invalid" value={batch.rowsInvalid} tone="bad" />
          <Stat label="Potential duplicates" value={potentialDuplicates} />
        </section>
      )}

      {isPreview && !needsMapping && (
        <p className="mb-4 text-sm text-muted-foreground">
          {batch.periodFrom && (
            <>
              Period {formatIsoDate(batch.periodFrom)} – {formatIsoDate(batch.periodTo)} ·{' '}
            </>
          )}
          {batch.rowsDuplicate} certain duplicate(s) will be skipped, {batch.rowsNeedsReview} need
          your decision, {Math.max(toImport - batch.rowsNeedsReview, 0)} will be imported as new.
        </p>
      )}

      {(needsMapping || editingMapping) && canWrite && (
        <Card className="mb-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">
              {needsMapping ? 'Tell us what each column means' : 'Change column mapping'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {needsMapping
                ? 'We could not recognise all required columns automatically. Nothing is guessed: choose them below.'
                : 'Changing the mapping re-reads every row. Your review decisions are reset.'}
            </p>
          </div>
          <MappingEditor batch={batch} onDone={() => setEditingMapping(false)} />
        </Card>
      )}

      {!needsMapping && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Filter rows" className="flex flex-wrap gap-1.5">
              {FILTERS.map((filter) => (
                <Button
                  key={filter.label}
                  size="sm"
                  variant={decision === filter.value ? 'default' : 'outline'}
                  aria-pressed={decision === filter.value}
                  onClick={() => {
                    setDecision(filter.value);
                    setPage(1);
                  }}
                >
                  {filter.label}
                </Button>
              ))}
            </div>
            {isPreview && canWrite && !editingMapping && (
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setEditingMapping(true)}
              >
                <FileSpreadsheet aria-hidden="true" /> Change columns
              </Button>
            )}
          </div>

          {rows.isPending && <LoadingRows rows={4} />}
          {rows.isError && (
            <ErrorState message="Rows could not be loaded." onRetry={() => void rows.refetch()} />
          )}
          {rows.data && rows.data.total === 0 && (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              No rows in this view.
            </p>
          )}
          {rows.data && rows.data.total > 0 && (
            <>
              <ImportRowsTable
                rows={rows.data.data}
                editable={isPreview && canWrite}
                resolvingId={resolve.isPending ? (resolve.variables?.rowId ?? null) : null}
                onResolve={(rowId, resolution) => resolve.mutate({ rowId, resolution })}
              />
              <Pagination
                page={rows.data.page}
                pageSize={rows.data.pageSize}
                total={rows.data.total}
                label="rows"
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}

      {isPreview && (
        <Card className="mt-6 gap-3">
          {blockedByReview && (
            <Alert variant="warning">
              {batch.unresolvedReviewRows} row(s) need a decision before you can confirm. Use the
              “Needs review” filter.
            </Alert>
          )}
          {batch.fileAlreadyImported && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={reimport}
                onChange={(event) => setReimport(event.target.checked)}
              />
              I understand this file was imported before and want to process it again.
            </label>
          )}
          {commitError && <Alert variant="error">{commitError}</Alert>}
          <div className="flex flex-wrap justify-end gap-2">
            {canWrite && (
              <Button variant="outline" onClick={() => setConfirmCancel(true)}>
                Cancel import
              </Button>
            )}
            <Button disabled={!canCommit} onClick={() => setConfirmImport(true)}>
              Confirm and import
            </Button>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmImport}
        onOpenChange={setConfirmImport}
        title="Import these transactions?"
        description={`${Math.max(toImport - batch.rowsNeedsReview, 0)} new row(s) plus your review decisions will be added to ${batch.accountName}. Invalid rows and certain duplicates are skipped.`}
        confirmLabel="Import now"
        pending={commit.isPending}
        onConfirm={() =>
          commit.mutate(reimport, {
            onSuccess: () => setConfirmImport(false),
            onError: () => setConfirmImport(false),
          })
        }
      />
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this import?"
        description="Nothing has been imported yet. The preview will be discarded and no transactions will be created."
        confirmLabel="Cancel import"
        cancelLabel="Keep reviewing"
        destructive
        pending={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined, { onSuccess: () => void navigate('/imports') })}
      />
    </>
  );
}
