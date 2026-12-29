import { createHash } from 'node:crypto';
import type { RawTable } from '../parsers/types';
import { readCsv } from './csv';
import {
  assertLooksLikeZip,
  assertSafeXlsxArchive,
  assertSize,
  extensionOf,
  fileError,
  locateHeaderRow,
  sanitizeFilename,
  type ReadLimits,
} from './safety';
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
  } else {
    const result = readCsv(buffer);
    grid = result.grid;
    delimiter = result.delimiter;
    encoding = result.encoding;
    warnings.push(...result.warnings);
  }

  const headerIndex = locateHeaderRow(grid, input.headerRow);
  const rawHeaders = grid[headerIndex] ?? [];
  const width = Math.max(
    rawHeaders.length,
    ...grid.slice(headerIndex + 1).map((row) => row.length),
  );
  const headers = Array.from(
    { length: width },
    (_, i) => rawHeaders[i]?.trim() || `Column ${i + 1}`,
  );

  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  grid.slice(headerIndex + 1).forEach((row, offset) => {
    if (row.every((value) => value.trim() === '')) return;
    rows.push(Array.from({ length: width }, (_, i) => row[i] ?? ''));
    rowNumbers.push(headerIndex + 2 + offset);
  });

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
      headerRowNumber: headerIndex + 1,
      sheetName,
      sheetNames,
      delimiter,
      encoding,
      warnings,
    },
    fileHash: createHash('sha256').update(buffer).digest('hex'),
    displayName: sanitizeFilename(input.filename),
  };
}
