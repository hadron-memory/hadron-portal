/**
 * portal#2690 — the SelectMemory footer and empty state. IDs live under `select-memory.*`.
 * The result count follows CLDR plural categories like the chat row's message count: `-one` and `-other` carry
 * the English defaults, and an untranslated category falls back to English for n.
 */
import { t } from './t';

// t() has no active-locale API yet, so the shipped copy is written in English and `results` asks for English's
// categories (the chat row's message count does the same). `resultsIn` takes the locale so the day a loader
// exposes one, the call site passes it and no id changes; the test drives it with Polish.
const COPY_LOCALE = 'en';

export function resultsIn(locale: string, n: number): string {
  const category = new Intl.PluralRules(locale).select(n);
  const english = new Intl.PluralRules(COPY_LOCALE).select(n) === 'one' ? '{n} result' : '{n} results';
  return t(`select-memory.results-${category}`, english, { n: String(n) });
}

export const selectMemoryStrings = {
  results: (n: number): string => resultsIn(COPY_LOCALE, n),
  page: (page: number, pages: number): string => t('select-memory.page', 'Page {page} of {pages}', { page: String(page), pages: String(pages) }),
  /** The count, then the page, in the locale's own order. */
  summary: (results: string, page: string): string => t('select-memory.summary', '{results} · {page}', { results, page }),
  previous: (): string => t('select-memory.previous', '← Previous'),
  next: (): string => t('select-memory.next', 'Next →'),
  empty: (): string => t('select-memory.empty', 'No memories found.'),
};
