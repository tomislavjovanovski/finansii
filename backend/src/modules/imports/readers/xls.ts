import * as XLSX from 'xlsx';
import { fileError } from './safety';

export interface XlsGrid {
  grid: string[][];
  sheetName: string;
  sheetNames: string[];
}

// SheetJS types its SSF helpers loosely; this is their documented shape.
const ssf = XLSX.SSF as unknown as {
  is_date(format: string | number): boolean;
  parse_date_code(serial: number): { y: number; m: number; d: number } | null;
};

const MAX_COLUMNS = 200;
// Rows read beyond the configured row limit, so a long preamble does not hide the real data.
const ROW_SLACK = 500;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Faithful text of one cell. Dates become ISO calendar days straight from the serial number (no timezone
 * conversion can shift the day); other numbers keep their shortest exact decimal form. Formulas are never
 * evaluated or even parsed: only the values cached in the file are read.
 */
function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (cell.z && ssf.is_date(cell.z)) {
      const parts = ssf.parse_date_code(cell.v);
      if (parts) return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`;
    }
    return String(cell.v);
  }
  if (cell.t === 's' || cell.t === 'b') return String(cell.v);
  if (cell.t === 'd' && cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  return '';
}

/**
 * Reads a legacy Excel 97-2003 (BIFF) workbook into strings. The caller has already checked the OLE2
 * signature and the file size. Macros, password protection and oversized sheets are refused.
 */
export function readXls(
  buffer: Buffer,
  requestedSheet: string | undefined,
  maxRows: number,
): XlsGrid {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      cellNF: true,
      cellDates: false,
      bookVBA: true,
      sheetRows: maxRows + ROW_SLACK,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (message.includes('password') || message.includes('encrypt')) {
      throw fileError(422, 'UNREADABLE_FILE', 'The workbook is password-protected.');
    }
    throw fileError(
      422,
      'UNREADABLE_FILE',
      'The Excel workbook could not be read. It may be corrupt or password-protected.',
    );
  }

  if (workbook.vbaraw) {
    throw fileError(422, 'UNSAFE_WORKBOOK', 'Workbooks with macros are not accepted.');
  }

  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) throw fileError(422, 'NO_DATA', 'The workbook contains no sheets.');

  const rowCount = (name: string): number => {
    const ref = workbook.Sheets[name]?.['!ref'];
    return ref ? XLSX.utils.decode_range(ref).e.r + 1 : 0;
  };
  const chosenName = requestedSheet
    ? sheetNames.find((name) => name === requestedSheet)
    : (sheetNames.find((name) => rowCount(name) >= 2) ?? sheetNames[0]);
  const sheet = chosenName ? workbook.Sheets[chosenName] : undefined;
  if (!chosenName || !sheet) {
    throw fileError(422, 'SHEET_NOT_FOUND', `The workbook has no sheet named "${requestedSheet}".`);
  }

  const ref = sheet['!ref'];
  if (!ref) return { grid: [], sheetName: chosenName, sheetNames };
  const range = XLSX.utils.decode_range(ref);
  if (range.e.c + 1 > MAX_COLUMNS) {
    throw fileError(422, 'UNSAFE_WORKBOOK', `The sheet has more than ${MAX_COLUMNS} columns.`);
  }

  const grid: string[][] = [];
  // Always from A1, so grid indexes equal the row numbers shown in Excel even if the used range starts lower.
  for (let r = 0; r <= range.e.r; r += 1) {
    const row: string[] = [];
    for (let c = 0; c <= range.e.c; c += 1) {
      row.push(cellText(sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
    }
    grid.push(row);
  }
  return { grid, sheetName: chosenName, sheetNames };
}
