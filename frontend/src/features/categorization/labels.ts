/** Small display helpers shared by the categorization screens. */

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
]);

/**
 * Card descriptions start with the city ("KUMANOVO   OKTA PETROL 12"). For a suggested rule keyword the
 * city and trailing numbers are noise, so they are dropped (the keyword stays editable by the user).
 */
export function stripLeadingCityText(text: string): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const first = (words[0] ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const rest = CITIES.has(first) && words.length > 1 ? words.slice(1) : words;
  while (rest.length > 1 && /^[\d#/.-]+$/.test(rest[rest.length - 1] ?? '')) rest.pop();
  return rest.join(' ');
}
