import type { ParserInfoDto } from '@finansii/shared';
import { genericParser } from './generic';
import { nlbAdapter } from './nlb';
import type { RawTable, StatementParser } from './types';

/** Explicit registry: adding a bank = a new file plus one line here. */
const PARSERS: readonly StatementParser[] = [genericParser, nlbAdapter];

export function listParsers(): ParserInfoDto[] {
  return PARSERS.map((parser) => ({
    key: parser.key,
    label: parser.label,
    bankCode: parser.bankCode,
    formats: parser.formats,
    validated: parser.validated,
    ...(parser.note ? { note: parser.note } : {}),
  }));
}

export function findParser(key: string): StatementParser | undefined {
  return PARSERS.find((parser) => parser.key === key);
}

/** Only validated parsers may be used to import real data. */
export function findUsableParser(key: string): StatementParser | undefined {
  const parser = findParser(key);
  return parser?.validated ? parser : undefined;
}

export const DEFAULT_PARSER_KEY = genericParser.key;

/**
 * Picks the validated bank parser that recognises the table with high confidence, else the generic
 * parser (which always works with a user-confirmed column mapping). Unvalidated parsers are never chosen.
 */
export function selectParser(table: RawTable): StatementParser {
  const candidates = PARSERS.filter(
    (parser) => parser.validated && parser.key !== DEFAULT_PARSER_KEY,
  )
    .map((parser) => ({ parser, score: parser.detect(table) }))
    .filter((entry) => entry.score >= 0.8)
    .sort((a, b) => b.score - a.score);
  return candidates[0]?.parser ?? genericParser;
}
