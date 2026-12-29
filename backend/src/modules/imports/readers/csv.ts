import { parse } from 'csv-parse/sync';
import { fileError } from './safety';

const DELIMITERS = [',', ';', '\t', '|'] as const;

export interface DecodedText {
  text: string;
  encoding: string;
  warning: string | null;
}

/** UTF-8 (with or without BOM), UTF-16 LE/BE with BOM, otherwise Windows-1251 as a last resort. */
export function decodeText(buffer: Buffer): DecodedText {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(buffer.subarray(2)),
      encoding: 'utf-16le',
      warning: null,
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(buffer.subarray(2)),
      encoding: 'utf-16be',
      warning: null,
    };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { text: text.replace(/^\uFEFF/, ''), encoding: 'utf-8', warning: null };
  } catch {
    return {
      text: new TextDecoder('windows-1251').decode(buffer),
      encoding: 'windows-1251',
      warning:
        'The file is not UTF-8; it was read as Windows-1251. If letters look wrong, re-export the file as UTF-8.',
    };
  }
}

/** Counts a delimiter in a line, ignoring text inside double quotes. */
function countOutsideQuotes(line: string, delimiter: string): number {
  let inQuotes = false;
  let count = 0;
  for (const char of line) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && char === delimiter) count += 1;
  }
  return count;
}

export function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r\n|\n|\r/)
    .filter((line) => line.trim() !== '')
    .slice(0, 25);
  let best: { delimiter: string; score: number } = { delimiter: ',', score: 0 };
  for (const delimiter of DELIMITERS) {
    const counts = lines
      .map((line) => countOutsideQuotes(line, delimiter))
      .filter((count) => count > 0);
    if (counts.length === 0) continue;
    // Prefer the delimiter that appears on most lines with the most common column count.
    const frequency = new Map<number, number>();
    for (const count of counts) frequency.set(count, (frequency.get(count) ?? 0) + 1);
    const [commonCount = 0, commonLines = 0] =
      [...frequency.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    const score = commonLines * 1000 + commonCount;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

export interface CsvGrid {
  grid: string[][];
  delimiter: string;
  encoding: string;
  warnings: string[];
}

export function readCsv(buffer: Buffer): CsvGrid {
  const hasUtf16Bom =
    buffer.length >= 2 &&
    (buffer[0] === 0xff || buffer[0] === 0xfe) &&
    (buffer[1] === 0xfe || buffer[1] === 0xff);
  // UTF-16 text legitimately contains NUL bytes; anything else with a NUL is binary.
  if (!hasUtf16Bom && buffer.includes(0)) {
    throw fileError(415, 'CONTENT_MISMATCH', 'The file is named .csv but contains binary data.');
  }
  const decoded = decodeText(buffer);
  const delimiter = detectDelimiter(decoded.text);
  let records: string[][];
  try {
    records = parse(decoded.text, {
      delimiter,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: false,
      bom: true,
    });
  } catch (cause) {
    const line = (cause as { lines?: number }).lines;
    throw fileError(
      422,
      'CSV_PARSE_ERROR',
      `The CSV could not be read${line ? ` (problem near line ${line})` : ''}. Check for unbalanced quotes.`,
    );
  }
  return {
    grid: records.map((record) => record.map((value) => value.replace(/\u00a0/g, ' '))),
    delimiter,
    encoding: decoded.encoding,
    warnings: decoded.warning ? [decoded.warning] : [],
  };
}
