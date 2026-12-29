import { ParserNotValidatedError, type StatementParser } from './types';

/**
 * NLB Banka adapter — INTENTIONALLY NOT IMPLEMENTED.
 *
 * No real NLB export was available when this was written, and the column names, file layout, date and
 * number formats of NLB statements must not be guessed. The adapter exists so the architecture is in
 * place: once a sample is provided, only `detect`, `suggestMapping` (or a bespoke `parseRows`) and its
 * fixtures need to be completed — nothing else in the pipeline changes.
 *
 * Until then it never auto-detects, and any attempt to use it fails with a clear error. Users import
 * NLB statements with the generic CSV/Excel parser and a column mapping they confirm themselves.
 * What is needed to finish it is listed in docs/IMPORT_ENGINE.md ("Required samples").
 */
export const nlbAdapter: StatementParser = {
  key: 'nlb-mk',
  label: 'NLB Banka (not yet available)',
  bankCode: 'NLB_MK',
  formats: ['csv', 'xlsx'],
  validated: false,
  note: 'Awaiting a real sample export. Use the generic parser meanwhile.',
  detect: () => 0,
  suggestMapping: () => ({}),
  parseRows: () => {
    throw new ParserNotValidatedError('nlb-mk');
  },
};
