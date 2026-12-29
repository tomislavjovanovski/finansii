import writeXlsxFile from 'write-excel-file/node';

/**
 * Synthetic statement builders for tests. Nothing here resembles a real bank export; the layouts are
 * deliberately generic. Never add real transaction data to tests.
 */

export const STANDARD_HEADERS = ['Date', 'Description', 'Amount', 'Currency', 'Reference'];

export type Cell = string | number | null;

function quote(value: string, delimiter: string): string {
  return value.includes(delimiter) || value.includes('"') || value.includes('\n')
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

export function csv(
  rows: readonly (readonly Cell[])[],
  options: { delimiter?: string; bom?: boolean; eol?: string; preamble?: string[] } = {},
): Buffer {
  const delimiter = options.delimiter ?? ',';
  const lines = [
    ...(options.preamble ?? []),
    ...rows.map((row) =>
      row.map((cell) => quote(cell === null ? '' : String(cell), delimiter)).join(delimiter),
    ),
  ];
  const text = lines.join(options.eol ?? '\n') + (options.eol ?? '\n');
  return Buffer.from((options.bom ? '\uFEFF' : '') + text, 'utf8');
}

export async function xlsx(
  rows: readonly (readonly (Cell | Date)[])[],
  options: { sheet?: string } = {},
): Promise<Buffer> {
  const data = rows.map((row) =>
    row.map((cell) => {
      if (cell === null) return null;
      if (cell instanceof Date) return { value: cell, type: Date, format: 'dd/mm/yyyy' };
      if (typeof cell === 'number') return { value: cell, type: Number };
      return { value: cell };
    }),
  );
  return writeXlsxFile(data as never, { sheet: options.sheet ?? 'Statement' }).toBuffer();
}

/** A tiny valid statement: header + rows of [date, description, amount, currency, reference]. */
export function statementRows(rows: Cell[][]): Cell[][] {
  return [STANDARD_HEADERS, ...rows];
}
