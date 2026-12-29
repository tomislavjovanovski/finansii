import { ClipboardList, Loader2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/states';
import { useAccounts } from '@/features/accounts/queries';
import { useActiveMembership } from '@/features/auth/queries';
import { useImportHistory, useParsers, useUploadImport } from '@/features/imports/queries';
import { ApiError } from '@/lib/api';
import { formatDate, formatIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';

type Tab = 'new' | 'history';

export function ImportCenterPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'history' ? 'history' : 'new';
  const select = (next: Tab) => setParams(next === 'new' ? {} : { tab: next });

  return (
    <>
      <PageHeader
        title="Import Center"
        description="Bring in bank statements (CSV or Excel). You always see a preview first; nothing is imported until you confirm."
      />
      <div role="tablist" aria-label="Import Center sections" className="mb-5 flex gap-1 border-b">
        {(
          [
            ['new', 'New import'],
            ['history', 'Import history'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            id={`tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`panel-${value}`}
            onClick={() => select(value)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === value
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'new' ? <NewImport /> : <History />}
      </div>
    </>
  );
}

function NewImport() {
  const navigate = useNavigate();
  const membership = useActiveMembership();
  const accounts = useAccounts(false);
  const parsers = useParsers();
  const upload = useUploadImport();
  const [accountId, setAccountId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const canWrite = membership !== null && membership.role !== 'VIEWER';
  // Mirrors the server rule: own accounts, or shared accounts for owners/admins.
  const importable = (accounts.data ?? []).filter(
    (account) =>
      account.ownerMemberId === membership?.memberId ||
      (account.visibility === 'SHARED' &&
        (membership?.role === 'OWNER' || membership?.role === 'ADMIN')),
  );
  const serverError = upload.error instanceof ApiError ? upload.error.message : null;

  if (!canWrite) {
    return (
      <Alert variant="info">Viewers can browse import history but cannot import statements.</Alert>
    );
  }
  if (accounts.isPending) return <LoadingRows rows={2} />;
  if (accounts.isError)
    return (
      <ErrorState message="Accounts could not be loaded." onRetry={() => void accounts.refetch()} />
    );
  if (importable.length === 0) {
    return (
      <EmptyState
        icon={Upload}
        title="Add an account first"
        description="Choose which bank account a statement belongs to. Create the account, then come back to import."
        action={
          <Button asChild>
            <Link to="/accounts">Go to bank accounts</Link>
          </Button>
        }
      />
    );
  }

  const submit = () => {
    setLocalError(null);
    if (!accountId) return setLocalError('Choose the account this statement belongs to.');
    if (!file) return setLocalError('Choose a CSV, XLSX or XLS file.');
    upload.mutate(
      { accountId, file },
      { onSuccess: (batch) => void navigate(`/imports/${batch.id}`) },
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>1. Choose account and file</CardTitle>
          <CardDescription>
            CSV, XLSX and XLS are supported (PDF is not). Files are read in your browser session and
            only the extracted rows are kept — the file itself is never stored.
          </CardDescription>
        </CardHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {(localError ?? serverError) && (
            <Alert variant="error">{localError ?? serverError}</Alert>
          )}
          <Field id="import-account" label="Bank account">
            <Select
              id="import-account"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
            >
              <option value="">Select an account…</option>
              {importable.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.bank.name} · {account.currency}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="import-file"
            label="Statement file"
            hint="Maximum 10 MB. Excel files with macros or external links are rejected."
          >
            <input
              id="import-file"
              type="file"
              accept=".csv,.xlsx,.xls"
              className="block w-full cursor-pointer rounded-md border border-input bg-card text-sm file:mr-3 file:cursor-pointer file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-sm file:font-medium"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={upload.isPending}>
              {upload.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Upload and preview
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Supported formats</CardTitle>
          <CardDescription>Bank-specific readers are added independently.</CardDescription>
        </CardHeader>
        <ul className="flex flex-col gap-3 text-sm">
          {parsers.data?.map((parser) => (
            <li key={parser.key} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{parser.label}</span>
                <Badge variant={parser.validated ? 'default' : 'secondary'}>
                  {parser.validated ? 'Available' : 'Not available yet'}
                </Badge>
              </div>
              {parser.note && <p className="text-xs text-muted-foreground">{parser.note}</p>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function History() {
  const [page, setPage] = useState(1);
  const history = useImportHistory(page);

  if (history.isPending) return <LoadingRows rows={4} />;
  if (history.isError)
    return (
      <ErrorState
        message="Import history could not be loaded."
        onRetry={() => void history.refetch()}
      />
    );
  if (history.data.total === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No imports yet"
        description="Each uploaded statement appears here with its results, whether or not you confirmed it."
      />
    );
  }
  return (
    <>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[44rem] text-sm">
          <caption className="sr-only">Import history</caption>
          <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                File
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Account
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Detected
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Imported
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Duplicates
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Invalid
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {history.data.data.map((batch) => (
              <tr key={batch.id}>
                <td className="px-3 py-2">
                  <Link
                    to={`/imports/${batch.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {batch.originalFilename}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(batch.createdAt)}
                    {batch.periodFrom &&
                      ` · ${formatIsoDate(batch.periodFrom)} – ${formatIsoDate(batch.periodTo)}`}
                  </p>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{batch.accountName}</td>
                <td className="px-3 py-2">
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
                      ? 'Awaiting confirmation'
                      : batch.status.charAt(0) + batch.status.slice(1).toLowerCase()}
                  </Badge>
                </td>
                <td className="tabular px-3 py-2 text-right">{batch.rowsDetected}</td>
                <td className="tabular px-3 py-2 text-right">{batch.rowsImported}</td>
                <td className="tabular px-3 py-2 text-right">
                  {batch.status === 'COMMITTED' ? batch.rowsSkippedDuplicate : batch.rowsDuplicate}
                </td>
                <td className="tabular px-3 py-2 text-right">{batch.rowsInvalid}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={history.data.page}
        pageSize={history.data.pageSize}
        total={history.data.total}
        label="imports"
        onPageChange={setPage}
      />
    </>
  );
}
