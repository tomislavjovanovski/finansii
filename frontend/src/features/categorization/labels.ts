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

/**
 * The keyword to learn from one transaction: its first two words once the city, numbers and terminal codes
 * are gone ("KUMANOVO OKTA PETROL 12" -> "OKTA PETROL"). Mirrors the server's grouping so a click here and a
 * group on the review list produce the same tag.
 */
export function learnKeyword(text: string): string {
  return stripLeadingCityText(text)
    .split(' ')
    .filter((word) => word !== '' && !/^[\d#/.*-]+$/.test(word))
    .slice(0, 2)
    .join(' ');
}
