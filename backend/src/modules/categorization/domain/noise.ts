import { tokenize } from '../../../shared/text';

/**
 * Card terminals print the city before the merchant ("KUMANOVO   OKTA PETROL 12"). The city says where the
 * purchase happened, not who was paid, so it is dropped when grouping similar descriptions. Only a LEADING
 * city is removed, and only when something else follows it. Normalized (lowercase ASCII) names.
 */
const CITIES = new Set([
  'skopje',
  'kumanovo',
  'bitola',
  'ohrid',
  'tetovo',
  'prilep',
  'veles',
  'strumica',
  'stip',
  'kocani',
  'gostivar',
  'kicevo',
  'struga',
  'gevgelija',
  'kavadarci',
  'negotino',
  'radovis',
  'berovo',
  'delcevo',
  'probistip',
  'vinica',
  'resen',
  'debar',
  'krusevo',
  'valandovo',
  'dojran',
  'makedonski brod',
  'sveti nikole',
  'demir kapija',
  'kriva palanka',
  'makedonska kamenica',
]);

/**
 * The text that identifies "the same kind of transaction": the counterparty (or description) without a
 * leading city, numbers or terminal codes, limited to its first two words. "KUMANOVO OKTA PETROL 12" and
 * "SKOPJE OKTA PETROL 7" share the key "okta petrol".
 */
export function groupKeyOf(description: string, counterpartyName: string | null): string {
  const tokens = stripLeadingCity(tokenize(counterpartyName ?? description)).filter(
    (token) => !/^\d+$/.test(token),
  );
  return tokens.slice(0, 2).join(' ');
}

export function stripLeadingCity(tokens: readonly string[]): string[] {
  for (const length of [3, 2, 1]) {
    if (tokens.length > length && CITIES.has(tokens.slice(0, length).join(' '))) {
      return tokens.slice(length);
    }
  }
  return [...tokens];
}
