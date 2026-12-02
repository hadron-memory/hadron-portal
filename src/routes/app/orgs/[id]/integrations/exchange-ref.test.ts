import { describe, expect, it } from 'vitest';
import { exchangeReference } from './exchange-ref';

const q = (s: string) => new URLSearchParams(s);

describe('exchangeReference', () => {
  it.each([
    ['exchangeError=server_error&ref=abc-123', 'abc-123'],
    ['exchangeError=server_error&ref=3f2b8c1e-9d4a-4c7e-8b1a-0f6e5d4c3b2a', '3f2b8c1e-9d4a-4c7e-8b1a-0f6e5d4c3b2a'],
    ['exchangeError=x&ref=' + 'a'.repeat(64), 'a'.repeat(64)],
    ['exchangeError=x&ref=NotAUuid42', 'NotAUuid42'],
  ])('%s', (query, expected) => {
    if (expected === null) return;
    expect(exchangeReference(q(query))).toBe(expected);
  });

  it.each([
    ['absent', 'exchangeError=x'],
    ['empty', 'exchangeError=x&ref='],
    ['repeated', 'exchangeError=x&ref=abc&ref=def'],
    ['repeated identical', 'exchangeError=x&ref=abc&ref=abc'],
    ['65 characters', 'exchangeError=x&ref=' + 'a'.repeat(65)],
    ['space', 'exchangeError=x&ref=ab%20cd'],
    ['markup', 'exchangeError=x&ref=%3Cb%3Ehi%3C%2Fb%3E'],
    ['underscore', 'exchangeError=x&ref=ab_cd'],
    ['unicode digits', 'exchangeError=x&ref=%D9%A1%D9%A2'],
    ['trailing newline', 'exchangeError=x&ref=abc%0A'],
    ['no exchangeError', 'ref=abc-123'],
    ['empty exchangeError', 'exchangeError=&ref=abc-123'],
  ])('shows nothing: %s', (_name, query) => {
    expect(exchangeReference(q(query))).toBeNull();
  });
});
