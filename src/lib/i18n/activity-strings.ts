/**
 * portal#3019 — the App Activity live region's count. IDs live under `app.activity.shown-*`.
 * The count follows CLDR plural categories like the SelectMemory result count: `-one` and `-other` carry
 * the English defaults, and an untranslated category falls back to English for n.
 */
import { t } from './t';

const COPY_LOCALE = 'en';

export function shownIn(locale: string, kind: string, n: number): string {
  const category = new Intl.PluralRules(locale).select(n);
  const english = new Intl.PluralRules(COPY_LOCALE).select(n) === 'one' ? 'Showing {kind}: {count} event' : 'Showing {kind}: {count} events';
  return t(`app.activity.shown-${category}`, english, { kind, count: String(n) });
}

export const activityStrings = {
  shown: (kind: string, n: number): string => shownIn(COPY_LOCALE, kind, n),
};
