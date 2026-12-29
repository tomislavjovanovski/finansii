import type { ImportResolution, ImportRowDecision, ImportRowDto } from '@finansii/shared';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { formatIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';

export const DECISION_LABELS: Record<ImportRowDecision, string> = {
  NEW: 'New',
  DUPLICATE: 'Duplicate',
  NEEDS_REVIEW: 'Needs review',
  INVALID: 'Invalid',
};

const OUTCOME_LABELS: Record<NonNullable<ImportRowDto['outcome']>, string> = {
  IMPORTED: 'Imported',
  SKIPPED_DUPLICATE: 'Skipped (duplicate)',
  SKIPPED_BY_USER: 'Skipped by you',
  UPDATED_EXISTING: 'Updated existing',
  INVALID: 'Not imported (invalid)',
};

const REASON_TEXT: Record<NonNullable<ImportRowDto['reviewReason']>, string> = {
  REFERENCE_CONFLICT:
    'Same bank reference as a transaction you already have, but the amount or date differs.',
  POSSIBLE_DUPLICATE:
    'Looks like a transaction you already have (same day and amount, similar text).',
  PENDING_COMPLETION: 'Looks like a pending transaction that has now been booked.',
};

const RESOLUTION_LABELS: Record<ImportResolution, string> = {
  IMPORT_AS_NEW: 'Import as a new transaction',
  SKIP: 'Skip this row',
  UPDATE_EXISTING: 'Mark the pending transaction as completed',
};

const RESOLUTIONS_BY_REASON: Record<
  NonNullable<ImportRowDto['reviewReason']>,
  ImportResolution[]
> = {
  REFERENCE_CONFLICT: ['IMPORT_AS_NEW', 'SKIP'],
  POSSIBLE_DUPLICATE: ['IMPORT_AS_NEW', 'SKIP'],
  PENDING_COMPLETION: ['UPDATE_EXISTING', 'IMPORT_AS_NEW', 'SKIP'],
};

function DecisionBadge({ row }: { row: ImportRowDto }) {
  const variant =
    row.decision === 'NEW'
      ? 'default'
      : row.decision === 'INVALID'
        ? 'destructive'
        : row.decision === 'NEEDS_REVIEW'
          ? 'demo'
          : 'secondary';
  return <Badge variant={variant}>{DECISION_LABELS[row.decision]}</Badge>;
}

export function ImportRowsTable({
  rows,
  editable,
  onResolve,
  resolvingId,
}: {
  rows: ImportRowDto[];
  editable: boolean;
  onResolve: (rowId: string, resolution: ImportResolution) => void;
  resolvingId?: string | null;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[46rem] text-sm">
        <caption className="sr-only">Rows found in the file</caption>
        <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Row
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Date
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Description
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Amount
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Type
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Result
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.id} className="align-top">
              <td className="px-3 py-2 text-muted-foreground">{row.rowIndex}</td>
              {row.parsed ? (
                <>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatIsoDate(row.parsed.transactionDate)}
                  </td>
                  <td className="max-w-[20rem] px-3 py-2">
                    <p className="truncate" title={row.parsed.description}>
                      {row.parsed.description}
                    </p>
                    {row.parsed.bankReference && (
                      <p className="text-xs text-muted-foreground">
                        Ref. {row.parsed.bankReference}
                      </p>
                    )}
                  </td>
                  <td
                    className={cn(
                      'tabular px-3 py-2 text-right font-medium whitespace-nowrap',
                      !row.parsed.amount.startsWith('-') && 'text-success',
                    )}
                  >
                    {row.parsed.amount} {row.parsed.currency}
                  </td>
                  <td className="px-3 py-2">
                    {row.parsed.type === 'INCOME' ? 'Income' : 'Expense'}
                    {row.parsed.status === 'PENDING' && (
                      <span className="text-muted-foreground"> · pending</span>
                    )}
                  </td>
                </>
              ) : (
                <td colSpan={4} className="px-3 py-2">
                  <p
                    className="truncate font-mono text-xs text-muted-foreground"
                    title={row.raw.join(' | ')}
                  >
                    {row.raw.join(' | ') || '(empty row)'}
                  </p>
                </td>
              )}
              <td className="px-3 py-2">
                <div className="flex flex-col items-start gap-1.5">
                  <DecisionBadge row={row} />
                  {row.outcome && (
                    <span className="text-xs text-muted-foreground">
                      {OUTCOME_LABELS[row.outcome]}
                    </span>
                  )}
                  {row.errors.length > 0 && (
                    <ul className="flex flex-col gap-0.5 text-xs text-destructive">
                      {row.errors.map((error, index) => (
                        <li key={index}>{error.message}</li>
                      ))}
                    </ul>
                  )}
                  {row.decision === 'NEEDS_REVIEW' && row.reviewReason && (
                    <div className="flex max-w-xs flex-col gap-1.5">
                      <p className="text-xs text-muted-foreground">
                        {REASON_TEXT[row.reviewReason]}
                      </p>
                      <label className="sr-only" htmlFor={`resolve-${row.id}`}>
                        Decision for row {row.rowIndex}
                      </label>
                      <Select
                        id={`resolve-${row.id}`}
                        value={row.resolution ?? ''}
                        disabled={!editable || resolvingId === row.id}
                        onChange={(event) =>
                          onResolve(row.id, event.target.value as ImportResolution)
                        }
                      >
                        <option value="" disabled>
                          Choose what to do…
                        </option>
                        {RESOLUTIONS_BY_REASON[row.reviewReason].map((resolution) => (
                          <option key={resolution} value={resolution}>
                            {RESOLUTION_LABELS[resolution]}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                  {row.decision === 'DUPLICATE' && !row.outcome && (
                    <span className="text-xs text-muted-foreground">
                      Already in your records — will be skipped.
                    </span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
