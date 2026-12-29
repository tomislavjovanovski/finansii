/**
 * Text normalization shared by import fingerprinting and (later) categorization.
 * Folds case, diacritics and Macedonian Cyrillic into plain lowercase ASCII so that
 * "ЛИДЛ Скопје", "Lidl Skopje" and "LIDL  SKOPJE" compare equal.
 */

// Cyrillic -> ASCII fold that matches what diacritic stripping does to the Latin spelling
// (ж/ž -> z, ч/č -> c, ш/š -> s, ќ/ḱ -> k, ѓ/ǵ -> g), so both scripts land on the same letters.
const CYRILLIC_FOLD: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  ѓ: 'g',
  е: 'e',
  ж: 'z',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  ќ: 'k',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'c',
  џ: 'dz',
  ш: 's',
  // Common non-Macedonian Cyrillic letters, so mixed data still folds.
  ы: 'y',
  э: 'e',
  ю: 'ju',
  я: 'ja',
  ё: 'e',
  й: 'j',
  щ: 'sc',
  ъ: '',
  ь: '',
};

// Latin letters that Unicode decomposition does not reduce to a base letter.
const LATIN_FOLD: Record<string, string> = {
  đ: 'd',
  ð: 'd',
  ł: 'l',
  ø: 'o',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ħ: 'h',
  ı: 'i',
  þ: 'th',
};

export function foldText(input: string): string {
  const lowered = input.toLowerCase();
  let out = '';
  for (const char of lowered) out += CYRILLIC_FOLD[char] ?? LATIN_FOLD[char] ?? char;
  return out.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** Lowercase ASCII words separated by single spaces; punctuation removed. */
export function normalizeText(input: string): string {
  return foldText(input)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenize(input: string): string[] {
  const normalized = normalizeText(input);
  return normalized ? normalized.split(' ') : [];
}

/** Jaccard similarity of the two texts' token sets, 0..1 (1 when both are empty). */
export function tokenSimilarity(a: string, b: string): number {
  const left = new Set(tokenize(a));
  const right = new Set(tokenize(b));
  if (left.size === 0 && right.size === 0) return 1;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 1 : shared / union;
}
