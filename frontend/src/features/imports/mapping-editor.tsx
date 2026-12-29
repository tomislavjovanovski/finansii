import {
  DATE_FORMATS,
  DECIMAL_SEPARATORS,
  importMappingSchema,
  type ImportBatchDto,
  type ImportMapping,
} from '@finansii/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { applyApiError } from '@/lib/form-errors';
import { useSetMapping } from './queries';

type ColumnField =
  | 'date'
  | 'description'
  | 'amount'
  | 'debit'
  | 'credit'
  | 'currency'
  | 'bookingDate'
  | 'reference'
  | 'counterparty'
  | 'bankCategory'
  | 'status'
  | 'balance';

const OPTIONAL: { field: ColumnField; label: string }[] = [
  { field: 'currency', label: 'Currency' },
  { field: 'bookingDate', label: 'Booking date' },
  { field: 'reference', label: 'Bank reference / transaction ID' },
  { field: 'counterparty', label: 'Counterparty / merchant' },
  { field: 'bankCategory', label: 'Bank category (optional hint)' },
  { field: 'status', label: 'Status (pending / booked)' },
  { field: 'balance', label: 'Balance after transaction' },
];

type Draft = Partial<Record<ColumnField, string>> & {
  dateFormat: ImportMapping['dateFormat'];
  decimalSeparator: ImportMapping['decimalSeparator'];
  split: boolean;
};

function initialDraft(batch: ImportBatchDto): Draft {
  const source: Partial<ImportMapping> = batch.mapping ?? batch.suggestedMapping ?? {};
  const draft: Draft = {
    dateFormat: source.dateFormat ?? 'auto',
    decimalSeparator: source.decimalSeparator ?? 'auto',
    split: source.debit !== undefined || source.credit !== undefined,
  };
  for (const field of [
    'date',
    'description',
    'amount',
    'debit',
    'credit',
    'currency',
    'bookingDate',
    'reference',
    'counterparty',
    'bankCategory',
    'status',
    'balance',
  ] as const) {
    const value = source[field];
    if (value !== undefined) draft[field] = String(value);
  }
  return draft;
}

/** Lets the user say which column holds what. Used when headers are not recognised, or to correct a guess. */
export function MappingEditor({ batch, onDone }: { batch: ImportBatchDto; onDone?: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => initialDraft(batch));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const save = useSetMapping(batch.id);

  const set = (field: keyof Draft, value: string | boolean) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const columnSelect = (field: ColumnField, label: string, required = false) => (
    <Field id={`map-${field}`} label={label} error={fieldErrors[field]}>
      <Select
        id={`map-${field}`}
        value={draft[field] ?? ''}
        onChange={(event) => set(field, event.target.value)}
      >
        <option value="">{required ? 'Select a column…' : '— not used —'}</option>
        {batch.headers.map((header, index) => (
          <option key={index} value={String(index)}>
            {header}
          </option>
        ))}
      </Select>
    </Field>
  );

  const submit = () => {
    setError(null);
    setFieldErrors({});
    const mapping: Record<string, unknown> = {
      dateFormat: draft.dateFormat,
      decimalSeparator: draft.decimalSeparator,
    };
    const fields: ColumnField[] = [
      'date',
      'description',
      ...(draft.split ? (['debit', 'credit'] as const) : (['amount'] as const)),
      ...OPTIONAL.map((option) => option.field),
    ];
    for (const field of fields) {
      const value = draft[field];
      if (value !== undefined && value !== '') mapping[field] = Number(value);
    }
    const parsed = importMappingSchema.safeParse(mapping);
    const missing: Record<string, string> = {};
    if (mapping['date'] === undefined) missing['date'] = 'Choose the date column.';
    if (mapping['description'] === undefined)
      missing['description'] = 'Choose the description column.';
    if (!draft.split && mapping['amount'] === undefined)
      missing['amount'] = 'Choose the amount column.';
    if (draft.split && mapping['debit'] === undefined)
      missing['debit'] = 'Choose the debit column.';
    if (draft.split && mapping['credit'] === undefined)
      missing['credit'] = 'Choose the credit column.';
    if (Object.keys(missing).length > 0 || !parsed.success) {
      setFieldErrors(missing);
      if (!parsed.success && Object.keys(missing).length === 0)
        setError('The column choices are not valid.');
      return;
    }
    save.mutate(parsed.data, {
      onSuccess: () => onDone?.(),
      onError: (err) =>
        setError(applyApiError(err, () => undefined) ?? 'The mapping could not be saved.'),
    });
  };

  return (
    <form
      aria-label="Column mapping"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {error && <Alert variant="error">{error}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        {columnSelect('date', 'Date', true)}
        {columnSelect('description', 'Description', true)}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">How are amounts stored?</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="amount-mode"
              checked={!draft.split}
              onChange={() => set('split', false)}
              className="accent-primary"
            />
            One signed amount column
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="amount-mode"
              checked={draft.split}
              onChange={() => set('split', true)}
              className="accent-primary"
            />
            Separate debit and credit columns
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {draft.split ? (
            <>
              {columnSelect('debit', 'Debit (money out)', true)}
              {columnSelect('credit', 'Credit (money in)', true)}
            </>
          ) : (
            columnSelect('amount', 'Amount', true)
          )}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="map-dateFormat" label="Date format">
          <Select
            id="map-dateFormat"
            value={draft.dateFormat}
            onChange={(event) => set('dateFormat', event.target.value)}
          >
            {DATE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {format === 'auto' ? 'Detect automatically' : format}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="map-decimal"
          label="Decimal separator"
          hint="Needed when a value like 1,234 could mean two things."
        >
          <Select
            id="map-decimal"
            value={draft.decimalSeparator}
            onChange={(event) => set('decimalSeparator', event.target.value)}
          >
            {DECIMAL_SEPARATORS.map((separator) => (
              <option key={separator} value={separator}>
                {separator === 'auto'
                  ? 'Detect automatically'
                  : separator === ','
                    ? 'Comma (1.234,56)'
                    : 'Dot (1,234.56)'}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Optional columns</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {OPTIONAL.map((option) => (
            <div key={option.field}>{columnSelect(option.field, option.label)}</div>
          ))}
        </div>
      </details>

      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Apply mapping and preview
        </Button>
      </div>
    </form>
  );
}
