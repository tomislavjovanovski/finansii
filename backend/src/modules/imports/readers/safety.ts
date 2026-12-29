import { AppError } from '../../../shared/errors';

export interface ReadLimits {
  maxBytes: number;
  maxRows: number;
}

const MAX_ZIP_ENTRIES = 500;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 150;

export function fileError(status: number, code: string, detail: string): AppError {
  return new AppError(status, code, 'Cannot import this file', detail);
}

/** Extension allow-list. `.xlsm`, `.pdf`, archives etc. are refused outright. */
export function extensionOf(filename: string): 'csv' | 'xlsx' | 'xls' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.xls')) return 'xls';
  throw fileError(
    415,
    'UNSUPPORTED_FILE_TYPE',
    'Only .csv, .xlsx and .xls files can be imported. PDF statements are not supported yet.',
  );
}

/** A display-safe file name: no path, no control characters, bounded length. */
export function sanitizeFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? 'upload';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'upload').slice(0, 200);
}

export function assertSize(buffer: Buffer, limits: ReadLimits): void {
  if (buffer.length === 0) throw fileError(400, 'FILE_EMPTY', 'The uploaded file is empty.');
  if (buffer.length > limits.maxBytes) {
    throw fileError(
      413,
      'FILE_TOO_LARGE',
      `The file is larger than the ${Math.floor(limits.maxBytes / 1024 / 1024)} MB limit.`,
    );
  }
}

/** XLSX files are ZIP archives; check the signature before handing anything to a parser. */
export function assertLooksLikeZip(buffer: Buffer): void {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw fileError(
      415,
      'CONTENT_MISMATCH',
      'The file is named .xlsx but is not a valid Excel workbook.',
    );
  }
}

const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/**
 * Legacy `.xls` workbooks are OLE2 compound files. Many banks save HTML or XML under an `.xls` name;
 * those are not Excel files and are refused with a clear message instead of being half-parsed.
 */
export function assertLooksLikeOle(buffer: Buffer): void {
  if (buffer.length < 512 || !buffer.subarray(0, 8).equals(OLE_SIGNATURE)) {
    throw fileError(
      415,
      'CONTENT_MISMATCH',
      'The file is named .xls but is not a valid Excel 97-2003 workbook. Open it in Excel and save it as .xlsx or .csv.',
    );
  }
}

/**
 * Inspects the ZIP central directory WITHOUT decompressing anything, to refuse zip bombs, macros,
 * external links, embedded objects and path-traversal entry names before a spreadsheet parser runs.
 */
export function assertSafeXlsxArchive(buffer: Buffer): void {
  const unsafe = (detail: string) => fileError(422, 'UNSAFE_WORKBOOK', detail);

  let eocd = -1;
  const lowest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let i = buffer.length - 22; i >= lowest; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1)
    throw fileError(415, 'CONTENT_MISMATCH', 'The Excel file is corrupt or incomplete.');

  const entryCount = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  if (entryCount === 0xffff || offset === 0xffffffff)
    throw unsafe('ZIP64 workbooks are not supported.');
  if (entryCount > MAX_ZIP_ENTRIES) throw unsafe('The workbook contains too many internal files.');

  const names = new Set<string>();
  let totalUncompressed = 0;
  let totalCompressed = 0;
  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw fileError(415, 'CONTENT_MISMATCH', 'The Excel file is corrupt.');
    }
    const compressed = buffer.readUInt32LE(offset + 20);
    const uncompressed = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;

    if (compressed === 0xffffffff || uncompressed === 0xffffffff)
      throw unsafe('ZIP64 workbooks are not supported.');
    if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
      throw unsafe('The workbook contains an invalid internal path.');
    }
    const lower = name.toLowerCase();
    if (lower.includes('vbaproject') || (lower.endsWith('.bin') && lower.includes('vba'))) {
      throw unsafe('Workbooks with macros are not accepted.');
    }
    if (lower.startsWith('xl/externallinks/'))
      throw unsafe('Workbooks with external links are not accepted.');
    if (lower.startsWith('xl/embeddings/') || lower.startsWith('xl/activex/')) {
      throw unsafe('Workbooks with embedded objects are not accepted.');
    }
    names.add(name);
    totalUncompressed += uncompressed;
    totalCompressed += compressed;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw unsafe('The workbook expands to an unreasonable size.');
    }
    if (compressed > 1024 && uncompressed / compressed > MAX_COMPRESSION_RATIO) {
      throw unsafe('The workbook has a suspicious compression ratio.');
    }
  }
  if (totalCompressed > 0 && totalUncompressed / totalCompressed > MAX_COMPRESSION_RATIO) {
    throw unsafe('The workbook has a suspicious compression ratio.');
  }
  if (!names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) {
    throw fileError(
      415,
      'CONTENT_MISMATCH',
      'The file is a ZIP archive but not an Excel workbook.',
    );
  }
}

/** Header-row detection: first row (within the first 30) that is mostly short text cells. */
export function locateHeaderRow(grid: readonly string[][], override: number | undefined): number {
  if (override !== undefined) {
    if (override > grid.length)
      throw fileError(422, 'HEADER_NOT_FOUND', `The file has no row ${override}.`);
    return override - 1;
  }
  const limit = Math.min(grid.length, 30);
  for (let i = 0; i < limit; i += 1) {
    const cells = (grid[i] ?? []).map((value) => value.trim()).filter(Boolean);
    if (cells.length < 3) continue;
    const textual = cells.filter(
      (value) => /\p{L}/u.test(value) && !/^[\d\s.,-]+$/.test(value),
    ).length;
    if (textual / cells.length >= 0.6) return i;
  }
  throw fileError(
    422,
    'HEADER_NOT_FOUND',
    'Could not find a header row (a row of column titles). Tell us which row contains the headers.',
  );
}
