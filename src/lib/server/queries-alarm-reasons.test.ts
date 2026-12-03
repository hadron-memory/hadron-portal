/** portal#2941 — the reads behind the ticker and template screens select `alarmReasons`. */
import { describe, expect, it } from 'vitest';
import { AGENT_TICKER_TEMPLATES_QUERY } from './agent-ticker-templates';
import { APP_TICKERS_QUERY, TICKER_QUERY } from './tickers';

describe('#2941 ticker reads select alarmReasons', () => {
  it.each([
    ['the App tickers list', APP_TICKERS_QUERY],
    ['the ticker page', TICKER_QUERY],
    ['the Agent ticker templates', AGENT_TICKER_TEMPLATES_QUERY],
  ])('%s', (_name, q) => {
    expect(q).toMatch(/\balarmReasons\b/);
  });
});
