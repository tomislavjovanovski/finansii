import readXlsxFile from 'read-excel-file/node';
import { fileError } from './safety';

export interface XlsxGrid {
  grid: string[][];
  sheetName: string;
  sheetNames: string[];
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    // Excel dates are timezone-less calendar days; the library returns them as UTC midnight.
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  // Anything else (e.g. rich-text objects) has no faithful text form; keep the cell empty rather than "[object Object]".
  return '';
}

/**
 * Reads a workbook into strings. Numbers are requested as their exact text (`parseNumber` identity), so
 * no value ever becomes a floating-point number here. Formulas are never evaluated: only the cached
 * values stored in the file are read.
 */
export async function readXlsx(
  buffer: Buffer,
  requestedSheet: string | undefined,
): Promise<XlsxGrid> {
  let sheets: { sheet: string; data: unknown[][] }[];
  try {
    sheets = await readXlsxFile(buffer, { parseNumber: (text: string) => text });
  } catch {
    throw fileError(
      422,
      'UNREADABLE_FILE',
      'The Excel workbook could not be read. It may be corrupt or password-protected.',
    );
  }
  if (sheets.length === 0) throw fileError(422, 'NO_DATA', 'The workbook contains no sheets.');

  const sheetNames = sheets.map((entry) => entry.sheet);
  const chosen = requestedSheet
    ? sheets.find((entry) => entry.sheet === requestedSheet)
    : (sheets.find((entry) => entry.data.length >= 2) ?? sheets[0]);
  if (!chosen) {
    throw fileError(422, 'SHEET_NOT_FOUND', `The workbook has no sheet named "${requestedSheet}".`);
  }
  return {
    grid: chosen.data.map((row) => row.map(cellToString)),
    sheetName: chosen.sheet,
    sheetNames,
  };
}
