import type {
  Currency,
  ImportFormat,
  ImportMapping,
  ImportRowErrorDto,
} from '@finansii/shared';
import type { NormalizedImportTx } from '../domain/dedupe';

/** A spreadsheet or CSV reduced to strings: the common input of every parser. */
export interface RawTable {
  format: ImportFormat;
  headers: string[];
  /** Data rows as strings, padded to the header width. Fully blank rows are removed. */
  rows: string[][];
  /** 1-based row number in the source file for each entry of `rows` (for error messages). */
  rowNumbers: number[];
  headerRowNumber: number;
  sheetName: string | null;
  sheetNames: string[];
  /** CSV only. */
  delimiter: string | null;
  encoding: string | null;
  warnings: string[];
}

export interface ParsedRowResult {
  tx: NormalizedImportTx | null;
  errors: ImportRowErrorDto[];
}

export interface ParseContext {
  accountCurrency: Currency;
  mapping: ImportMapping;
}

/**
 * One implementation per bank/format. The import pipeline only talks to this interface, so supporting
 * a new bank means adding a parser and registering it — nothing in duplicate detection, persistence
 * or the API changes.
 */
export interface StatementParser {
  key: string;
  label: string;
  bankCode: string | null;
  formats: ImportFormat[];
  /** False until the parser has been verified against a real export of that bank. */
  validated: boolean;
  note?: string;
  /** 0..1 confidence that this parser understands the table (used to auto-select). */
  detect(table: RawTable): number;
  suggestMapping(table: RawTable): Partial<ImportMapping>;
  parseRows(table: RawTable, context: ParseContext): ParsedRowResult[];
}

export class ParserNotValidatedError extends Error {
  constructor(readonly parserKey: string) {
    super(`Parser "${parserKey}" has not been validated against a real sample file`);
    this.name = 'ParserNotValidatedError';
  }
}
