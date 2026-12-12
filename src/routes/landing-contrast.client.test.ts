// #3142, #3140: the landing page's brand text, amber included, and the digits in its step circles clear WCAG AA (4.5:1)
// in both themes.
// The page is mounted, and each colour is resolved from the mounted element: its own class or inline colour over every
// background between it and the page.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';

type Rgb = [number, number, number];
type Theme = 'light' | 'dark';

const appCss = readFileSync('src/app.css', 'utf8');
const tailwind = readFileSync('node_modules/tailwindcss/theme.css', 'utf8');

const gamma = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);

function oklch(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ].map((v) => gamma(Math.min(1, Math.max(0, v)))) as Rgb;
}

const hex = (value: string): Rgb => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;

const declared = (sheet: string, name: string) => sheet.match(new RegExp(`--color-${name}:\\s*([^;]+);`))?.[1].trim();

// An app.css override wins over Tailwind's default, as it does in the built stylesheet. A value this cannot read throws
// rather than falling back to the default.
function token(name: string): Rgb {
  if (name === 'white') return [255, 255, 255];
  const value = declared(appCss, name) ?? declared(tailwind, name);
  if (value && /^#[0-9a-fA-F]{6}$/.test(value)) return hex(value);
  const m = value?.match(/^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (!m) throw new Error(`no readable colour token for ${name}: ${value}`);
  return oklch(Number(m[1]) / 100, Number(m[2]), Number(m[3]));
}

// jsdom writes an inline colour back as rgb(); anything else is unmeasurable and must fail rather than pass.
function css(value: string): Rgb {
  const m = value.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (!m) throw new Error(`unsupported inline colour "${value}"`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const COLOUR = '((?:[a-z]+-\\d{2,3})|white)';
function classColour(el: Element, utility: 'text' | 'bg', theme: Theme): { rgb: Rgb; alpha: number } | null {
  const pick = (prefix: string) => {
    const found = [...el.classList]
      .map((c) => c.match(new RegExp(`^${prefix}${utility}-${COLOUR}(?:/(\\d+))?$`)))
      .filter((m) => m !== null);
    if (found.length > 1) throw new Error(`two ${prefix}${utility} colours on <${el.tagName}>`);
    return found[0];
  };
  const m = (theme === 'dark' && pick('dark:')) || pick('');
  return m ? { rgb: token(m[1]), alpha: m[2] ? Number(m[2]) / 100 : 1 } : null;
}

function background(el: Element, theme: Theme): Rgb {
  const inline = (el as HTMLElement).style.backgroundColor || (el as HTMLElement).style.background;
  if (inline) return css(inline);
  const own = classColour(el, 'bg', theme);
  if (own?.alpha === 1) return own.rgb;
  // The page itself is painted by the root layout: bg-zinc-50, dark bg-zinc-950.
  const under = el.parentElement ? background(el.parentElement, theme) : token(theme === 'dark' ? 'zinc-950' : 'zinc-50');
  if (!own) return under;
  return own.rgb.map((c, i) => c * own.alpha + under[i] * (1 - own.alpha)) as Rgb;
}

function foreground(el: Element, theme: Theme): Rgb {
  const inline = (el as HTMLElement).style.color;
  if (inline) return css(inline);
  const own = classColour(el, 'text', theme);
  if (!own) throw new Error(`no text colour on <${el.tagName}> "${el.textContent}"`);
  return own.rgb;
}

const luminance = (c: Rgb) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
function ratio(fg: Rgb, bg: Rgb): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

let page: ReturnType<typeof mountComponent>;
beforeAll(() => { page = mountComponent(Page, {}); });
afterAll(() => page.unmount());

const all = (selector: string) => [...page.target.querySelectorAll<HTMLElement>(selector)];
function withText(selector: string, text: string): HTMLElement {
  const found = all(selector).filter((e) => e.textContent?.trim() === text);
  if (found.length !== 1) throw new Error(`${found.length} ${selector} read "${text}"`);
  return found[0];
}
const circles = () => all('div, span').filter((e) => e.classList.contains('rounded-full') && /^[1-9]$/.test(e.textContent?.trim() ?? ''));

const BRAND_TEXT: Array<[string, string]> = [
  ['h3', 'Stay in control'],
  ['span', 'Capture & protect'],
  ['h3', 'Knowledge graphs'],
  ['h3', 'Encryption & access control'],
  ['h3', 'Ultra-fast search'],
  ['h3', 'MCP & API native'],
];

// #3140: the sites that were inline amber, each with its ramp stop in the dark theme.
const AMBER_TEXT: Array<[string, string, string]> = [
  ['h3', 'Make AI genuinely useful', 'amber-500'],
  ['span', 'Make it AI-native', 'amber-400'],
  ['span', 'Automate & build agents', 'amber-500'],
  ['h3', 'Fact evolution', 'amber-500'],
  ['h3', 'Tasks, flows & agents', 'amber-400'],
];

describe.each(['light', 'dark'] as const)('landing page contrast, %s (#3142)', (theme) => {
  it.each(BRAND_TEXT)('%s "%s" clears 4.5:1', (selector, text) => {
    const el = withText(selector, text);
    expect(ratio(foreground(el, theme), background(el, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(AMBER_TEXT)('%s "%s" clears 4.5:1 (#3140)', (selector, text) => {
    const el = withText(selector, text);
    expect(ratio(foreground(el, theme), background(el, theme))).toBeGreaterThanOrEqual(4.5);
  });

  it('every step digit clears 4.5:1 on its circle', () => {
    expect(circles().map((c) => c.textContent?.trim())).toEqual(['1', '2', '3', '1', '2', '3']);
    const measured = circles().map((c, i) => ({ circle: i, ratio: ratio(foreground(c, theme), background(c, theme)) }));
    expect(measured.filter((m) => m.ratio < 4.5)).toEqual([]);
  });
});

describe('landing page brand colouring (#3142)', () => {
  it.each(BRAND_TEXT)('%s "%s" takes its colour from the theme, not from an inline style', (selector, text) => {
    expect(withText(selector, text).style.color).toBe('');
  });

  it.each(AMBER_TEXT)('%s "%s" is amber-800 in light and keeps its hue in dark (#3140)', (selector, text, dark) => {
    const el = withText(selector, text);
    expect(el.style.color).toBe('');
    expect(foreground(el, 'light')).toEqual(token('amber-800'));
    expect(foreground(el, 'dark')).toEqual(token(dark));
  });

  // hrn:node:hadronmemory.com:specs:cor:brd:010:01 wants the stop in the ramp. It is pinned at Tailwind's own
  // value, so no other amber-800 use changes.
  it('declares amber-800 in the ramp at the value it already rendered', () => {
    expect(declared(appCss, 'amber-800')).toBeDefined();
    expect(declared(appCss, 'amber-800')).toBe(declared(tailwind, 'amber-800'));
  });

  it('keeps the decorative circle fills and card borders', () => {
    expect(circles().map((c) => c.style.background || c.style.backgroundColor)).toEqual(
      ['#219ebc', '#ffb703', '#fb8500', '#219ebc', '#ffb703', '#fb8500'].map((h) => `rgb(${hex(h).join(', ')})`),
    );
    const borders = all('.border-l-4').map((c) => c.style.borderLeftColor);
    expect(borders).toEqual(['#8ecae6', '#023047', '#219ebc', '#8ecae6', '#fb8500', '#ffb703'].map((h) => `rgb(${hex(h).join(', ')})`));
  });

  it('the helpers reproduce the reported failures', () => {
    expect(ratio(token('indigo-400'), token('white'))).toBeCloseTo(3.14, 1);
    expect(ratio(token('indigo-400'), token('zinc-50'))).toBeCloseTo(3.01, 1);
    expect(ratio(token('indigo-200'), token('white'))).toBeCloseTo(1.79, 1);
    expect(ratio(token('indigo-900'), token('zinc-900'))).toBeCloseTo(1.28, 1);
    expect(ratio(token('amber-400'), token('white'))).toBeCloseTo(1.75, 1);
    expect(ratio(token('amber-500'), token('white'))).toBeCloseTo(2.48, 1);
  });
});

// #3153: the footer's muted text and the links that inherit it, in both themes.
describe.each(['light', 'dark'] as const)('landing page footer contrast, %s (#3153)', (theme) => {
  it('the footer text clears 4.5:1, and no link sets a resting colour of its own', () => {
    const [footer] = all('footer');
    expect(ratio(foreground(footer, theme), background(footer, theme))).toBeGreaterThanOrEqual(4.5);
    const links = all('footer a');
    expect(links.map((a) => a.textContent?.trim())).toEqual(['hadronmemory.com', 'Privacy', 'Terms']);
    // So the ratio above is theirs too; a resting `text-*` on a link would need measuring itself.
    expect(links.map((a) => [classColour(a, 'text', theme), a.style.color])).toEqual(links.map(() => [null, '']));
  });
});
