import type { Lang, Params } from './define';

/**
 * Message syntax: `{name}` inserts a value; `{count, plural, one {# item} other {# items}}` picks a form
 * with the language's plural rules (`#` is the number). Deliberately tiny: no dependency, no surprises.
 */
const PLURAL = /\{(\w+),\s*plural,\s*((?:\w+\s*\{[^{}]*\}\s*)+)\}/g;
const FORM = /(\w+)\s*\{([^{}]*)\}/g;

export function format(template: string, params: Params | undefined, lang: Lang): string {
  if (!params) return template;
  const withPlurals = template.replace(PLURAL, (_match, name: string, forms: string) => {
    const value = Number(params[name] ?? 0);
    const category = new Intl.PluralRules(lang).select(value);
    const options = new Map<string, string>();
    for (const form of forms.matchAll(FORM)) options.set(form[1] ?? '', form[2] ?? '');
    return (options.get(category) ?? options.get('other') ?? '').replace('#', String(value));
  });
  return withPlurals.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
