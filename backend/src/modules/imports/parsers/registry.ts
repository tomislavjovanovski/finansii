import type { ParserInfoDto } from '@finansii/shared';
import { genericParser } from './generic';
import { nlbAdapter } from './nlb';
import type { StatementParser } from './types';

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
