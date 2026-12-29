import { createHash } from 'node:crypto';
import { recognizeLayout } from '../parsers/layouts';
import type { RawTable } from '../parsers/types';
import { readCsv } from './csv';
import {
  assertLooksLikeOle,
  assertLooksLikeZip,
  assertSafeXlsxArchive,
  assertSize,
  extensionOf,
  fileError,
  locateHeaderRow,
  sanitizeFilename,
  type ReadLimits,
} from './safety';
import { readXls } from './xls';
import { readXlsx } from './xlsx';

export interface ReadFileInput {
  buffer: Buffer;
  filename: string;
  sheet?: string | undefined;
  headerRow?: number | undefined;
  limits: ReadLimits;
}

export interface ReadFileResult {
  table: RawTable;
  fileHash: string;
  displayName: string;
}

/**
 * Validates an uploaded file (size, extension, real content type, archive safety) and reduces it to a
 * {@link RawTable}. Nothing here touches the database or the file system.
 */
export async function readUploadedFile(input: ReadFileInput): Promise<ReadFileResult> {
  const { buffer, limits } = input;
  const format = extensionOf(input.filename);
  assertSize(buffer, limits);

  let grid: string[][];
  let sheetName: string | null = null;
  let sheetNames: string[] = [];
  let delimiter: string | null = null;
  let encoding: string | null = null;
  const warnings: string[] = [];

  if (format === 'xlsx') {
    assertLooksLikeZip(buffer);
    assertSafeXlsxArchive(buffer);
    const result = await readXlsx(buffer, input.sheet);
    grid = result.grid;
    sheetName = result.sheetName;
    sheetNames = result.sheetNames;
  } else if (format === 'xls') {
    assertLooksLikeOle(buffer);
    const result = readXls(buffer, input.sheet, limits.maxRows);
    grid = result.grid;
    sheetName = result.sheetName;
    sheetNames = result.sheetNames;
  } else {
    const result = readCsv(buffer);
    grid = result.grid;
    delimiter = result.delimiter;
    encoding = result.encoding;
    warnings.push(...result.warnings);
  }

  // A bank-specific layout is only applied when the user has not chosen a header row themselves.
  const layout = input.headerRow === undefined ? recognizeLayout(grid) : null;

  let headers: string[];
  let rows: string[][] = [];
  let rowNumbers: number[] = [];
  let headerRowNumber: number;
  if (layout) {
    ({ headers, rows, rowNumbers, headerRowNumber } = layout);
    warnings.push(...layout.warnings);
  } else {
    const headerIndex = locateHeaderRow(grid, input.headerRow);
    const rawHeaders = grid[headerIndex] ?? [];
    const width = Math.max(
      rawHeaders.length,
      ...grid.slice(headerIndex + 1).map((row) => row.length),
    );
    headers = Array.from({ length: width }, (_, i) => rawHeaders[i]?.trim() || `Column ${i + 1}`);
    grid.slice(headerIndex + 1).forEach((row, offset) => {
      if (row.every((value) => value.trim() === '')) return;
      rows.push(Array.from({ length: width }, (_, i) => row[i] ?? ''));
      rowNumbers.push(headerIndex + 2 + offset);
    });
    headerRowNumber = headerIndex + 1;
  }

  if (rows.length === 0)
    throw fileError(422, 'NO_DATA', 'No transaction rows were found below the header row.');
  if (rows.length > limits.maxRows) {
    throw fileError(
      422,
      'TOO_MANY_ROWS',
      `The file has ${rows.length} rows; the limit is ${limits.maxRows}. Split it into smaller date ranges.`,
    );
  }

  return {
    table: {
      format,
      headers,
      rows,
      rowNumbers,
      headerRowNumber,
      sheetName,
      sheetNames,
      delimiter,
      encoding,
      warnings,
      layoutKey: layout?.layoutKey ?? null,
      statementCurrency: layout?.statementCurrency ?? null,
    },
    fileHash: createHash('sha256').update(buffer).digest('hex'),
    displayName: sanitizeFilename(input.filename),
  };
}
