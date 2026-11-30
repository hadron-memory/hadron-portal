// portal#2135: App page, Keys tab — Generate Key centered on the label INPUT,
// and the key table filling the tab panel. portal#1487 adds the Grant scope
// dialog (row ⋯ menu → showModal): fits the viewport at every width, host
// field helper UNDER the field, and the empty-host refusal rendering inside
// the still-open dialog. Real Chromium, the compiled app CSS, and the REAL
// `/app/apps/[appId]/+page.svelte` inside a copy of the
// `/app` shell (sidebar `w-48 hidden sm:flex`, gutters, `min-w-0 flex-1`
// content column). Synthetic data from
// src/lib/test/fixtures/app-keys-layout-harness.ts: no server, no key minted,
// no provider. Independent QA owns the signed-in route matrix.
//
// jsdom has no layout, so these are the checks that prove it: measured
// rectangles and computed styles, never class names.
//
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:app-keys-layout
// Knobs: KEYS_WIDTH=<px> (one calibrated width), KEYS_SHOTS=<dir> (screenshots),
//        KEYS_MUTANT=<name> (apply one source mutant; the run must FAIL).
// Exit codes: 0 pass; 1 an assertion failed (with a mutant: it was KILLED, the
// wanted result); 2 a mutant SURVIVED; 3 the run itself is unsound (bad knob,
// a mutant that did not apply, the page reloaded under a leg), so no verdict.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';

// Each mutant reverts or breaks ONE part of the chosen implementation. The
// replacement must apply, or the run aborts: a mutant that silently did not
// apply would pass and prove nothing.
const MUTANTS = {
  // the input top-pinned in the shared row (the 44px button is the row's
  // tallest item, so the BUTTON's own self-start/stretch is equivalent to
  // self-center and is not a mutant: the input's alignment is what centers)
  'input-start': [[/@sm:self-center @sm:col-start-1 @sm:row-start-2/, '@sm:self-start @sm:col-start-1 @sm:row-start-2']],
  // the button lands on the label row, not the input row
  'button-row': [[/@sm:col-start-2 @sm:row-start-2/, '@sm:col-start-2 @sm:row-start-1']],
  // the old 42rem cap back around the table
  'table-capped': [[/<section data-testid="app-keys-section">/, '<section data-testid="app-keys-section" class="max-w-2xl">']],
  // "fit" by hiding the overflow instead of scrolling it (Tailwind v4 suffix
  // form; 4.2.1 compiles the prefix form too, so this is spelling only)
  'hidden-overflow': [[/<section data-testid="app-keys-section">/, '<section data-testid="app-keys-section" class="[&_[data-testid=data-table-scroller]]:overflow-hidden!">']],
  // never stack: the inline row is forced at every width
  'no-stack': [[/grid max-w-md grid-cols-1 gap-x-2 @sm:/, 'grid max-w-md grid-cols-[minmax(200px,1fr)_auto] gap-x-2 @sm:']],
  // the preview back to the #2137 state: a narrow column, and the value free to
  // break mid-token instead of staying on one line
  'preview-wrap': [
    [/(header: t\('app\.keys\.column\.preview', 'Preview'\),\s*size: )\d+/, (_, head) => `${head}70`],
    [/block truncate font-mono text-xs text-zinc-500/g, 'block break-all font-mono text-xs text-zinc-500'],
  ],
  // portal#1487: the grant dialog loses its viewport clamp — wider than a
  // phone screen, so the within-viewport check must catch it
  'dialog-unclamped': [[/w-\[calc\(100%-2rem\)\]/, 'w-[40rem]']],
  // portal#1487 review: the teardown no longer restores focus to the ⋯
  // trigger, so close drops focus to <body> — the Cancel/Escape/keyboard
  // legs must catch it. (The patterns match the COMPILED module the plugin
  // sees — the Svelte compiler flattens if/else to one line — so they stay
  // whitespace- and quote-tolerant; a non-match aborts the run below.)
  'no-focus-restore': [[/if \(grantScopeTriggerEl && grantScopeTriggerEl\.isConnected\) grantScopeTriggerEl\.focus\(\);\s*else document\.getElementById\(['"]section-keys-toggle['"]\)\?\.focus\(\);/, '']],
  // portal#1487 review: the fallback landing spot is gone, so a close whose
  // captured trigger is detached (the success path re-renders the rows)
  // drops focus to <body> — the detached-trigger leg must catch it
  'no-focus-fallback': [[/\s*else document\.getElementById\(['"]section-keys-toggle['"]\)\?\.focus\(\);/, '']],
  // hadron-portal#2688: the grant:read explanation loses its id (and with it
  // the describe-by link), so the grant:read leg must catch the missing
  // helper under the scope field
  'read-help-gone': [[/grant-scope-read-help/g, 'grant-scope-no-help']],
};
const mutantName = process.env.KEYS_MUTANT ?? null;
// An unsound run (bad knob, mutant that did not apply, page reloaded under a
// leg) is not a verdict: it exits 3, never the 1 a killed mutant or a failed
// assertion gives, so a harness fault can't pass for a mutant being caught.
const UNSOUND = 3;
const unsound = (msg) => { console.error(`UNSOUND: ${msg}`); process.exit(UNSOUND); };
if (mutantName && !MUTANTS[mutantName]) unsound(`KEYS_MUTANT must be one of ${Object.keys(MUTANTS).join(', ')}`);
let mutantApplied = false;
let mutantFailure = null;
const PAGE = /\/routes\/app\/apps\/\[appId\]\/\+page\.svelte$/;

const stub = (name) => resolve('src/lib/test/stubs', name);
// No SvelteKit plugin: it would resolve `$app/*` to the real runtime ahead of
// these aliases, and the page then talks to a kit client that isn't there.
// This is the client test lane's environment (vitest.config.ts), plus Tailwind.
const server = await createServer({
  configFile: false,
  // Own pre-bundle cache, so this run never invalidates the dev server's.
  cacheDir: 'node_modules/.vite-app-keys-layout',
  // Superforms imports `$app/*` itself; pre-bundling would resolve those
  // before the aliases apply.
  //
  // `entries` (portal#2137 LOCAL F1): with no index.html there is nothing for
  // Vite's startup scan to crawl, so on a cold cache it discovered deps
  // (marked, @tanstack/table-core) only when the page first imported them,
  // re-optimized and RELOADED the page mid-mount. Two copies of svelte's
  // runtime then threw lifecycle_outside_component / effect_orphan. Scanning
  // the harness's import graph up front pre-bundles every dep before the
  // first request; the run below also fails if a late re-optimization happens.
  optimizeDeps: { entries: ['src/lib/test/fixtures/app-keys-layout-harness.ts'], exclude: ['sveltekit-superforms'] },
  server: { host: '127.0.0.1', port: 0 },
  resolve: { alias: {
    $lib: resolve('src/lib'),
    '$app/navigation': stub('app-navigation.ts'),
    '$app/environment': stub('app-environment.ts'),
    '$app/stores': stub('app-stores.ts'),
    '$app/state': stub('app-state.ts'),
    '$app/forms': stub('app-forms.ts'),
    '$env/dynamic/public': stub('env-dynamic-public.ts'),
  } },
  plugins: [tailwindcss(), svelte(), {
    name: 'app-keys-mutant',
    enforce: 'pre',
    transform(code, id) {
      if (!mutantName || !PAGE.test(id.split('?')[0])) return null;
      let out = code;
      for (const [from, to] of MUTANTS[mutantName]) {
        if (!from.test(out)) { mutantFailure = `mutant ${mutantName} did not apply: ${from}`; throw new Error(mutantFailure); }
        out = out.replace(from, to);
      }
      mutantApplied = true;
      return out;
    },
  }],
});

// The calibrated widths. INLINE_AT is the subset where the gate requires the
// inline row (button centered on input); a width outside CALIBRATED has no
// stacked/inline expectation, so it is refused rather than half-checked.
const CALIBRATED = [320, 390, 768, 1024, 1440];
const INLINE_AT = new Set([768, 1024, 1440]);
if (process.env.KEYS_WIDTH && !CALIBRATED.includes(Number(process.env.KEYS_WIDTH))) {
  await server.close();
  unsound(`KEYS_WIDTH must be one of ${CALIBRATED.join(', ')}, got ${process.env.KEYS_WIDTH}`);
}
const WIDTHS = process.env.KEYS_WIDTH ? [Number(process.env.KEYS_WIDTH)] : CALIBRATED;
const STATES = ['default', 'error', 'generating'];
// The Scopes read's three answers, one leg each at one width: `ok` is every
// other leg, so these two prove the column and the failed note are absent.
const SCOPES_LEGS = ['hidden', 'failed'];
// The previews live once, in the harness; the page reads them back from there.
let PREVIEWS;
const failures = [];

function geometry() {
  const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
  const panel = document.getElementById('section-keys-body');
  const form = panel.querySelector('form[action="?/createKey"]');
  const input = form.querySelector('#label');
  const button = form.querySelector('button[type="submit"]');
  const error = form.querySelector('[role="alert"]');
  const scroller = panel.querySelector('[data-testid="data-table-scroller"]');
  const doc = document.scrollingElement;
  // The Keys prose's own cap (the wrapper around the create row), the width a
  // note meant to read like the other prose must stay inside.
  const prose = form.closest('.max-w-2xl');
  const note = [...panel.querySelectorAll('[role="status"] p')].find((p) => p.textContent.includes('what these keys may do'));
  // Preview cells: one line box each, and the whole value showing.
  const col = [...panel.querySelectorAll('thead th')].findIndex((th) => th.textContent.trim().startsWith('Preview'));
  const previewCells = [...panel.querySelectorAll('tbody tr')].map((tr) => tr.children[col]?.querySelector('span.font-mono'));
  const lineHeight = (el) => parseFloat(getComputedStyle(el).lineHeight);
  return {
    proseWidth: prose ? prose.getBoundingClientRect().width : null,
    note: note ? r(note) : null,
    scopesColumn: [...panel.querySelectorAll('thead th')].some((th) => th.textContent.trim().startsWith('Scopes')),
    previewLines: previewCells.map((el) => (el ? { lines: Math.round(el.getBoundingClientRect().height / lineHeight(el)), clipped: el.scrollWidth > el.clientWidth } : null)),
    panel: r(panel), panelContent: panel.clientWidth - parseFloat(getComputedStyle(panel).paddingLeft) - parseFloat(getComputedStyle(panel).paddingRight), form: r(form), input: r(input), button: r(button),
    error: error ? r(error) : null, scroller: r(scroller),
    scrollerClient: scroller.clientWidth, scrollerScroll: scroller.scrollWidth,
    scrollerOverflowX: getComputedStyle(scroller).overflowX,
    pageOverflow: doc.scrollWidth - doc.clientWidth,
    buttonText: button.textContent.trim(), buttonDisabled: button.disabled,
    buttonBg: getComputedStyle(button).backgroundColor,
    // Computed colours come back as oklch(); a 1x1 canvas resolves any of them to sRGB.
    buttonRgb: [getComputedStyle(button).color, getComputedStyle(button).backgroundColor].map((c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }),
    buttonOpacity: getComputedStyle(button).opacity,
    coarse: matchMedia('(pointer: coarse)').matches,
  };
}

// Scroll a cell into the scroller's view the way a reader would, then report
// whether it sits fully inside the scroller's visible box.
function reach(selector) {
  const scroller = document.querySelector('#section-keys-body [data-testid="data-table-scroller"]');
  const el = scroller.querySelector(selector);
  if (!el) return { found: false };
  scroller.scrollLeft = 0;
  const s = scroller.getBoundingClientRect();
  const before = el.getBoundingClientRect();
  scroller.scrollLeft += before.right - (s.left + scroller.clientWidth);
  if (scroller.scrollLeft < 0) scroller.scrollLeft = 0;
  const b = el.getBoundingClientRect();
  const out = { found: true, left: b.left - s.left, right: (s.left + scroller.clientWidth) - b.right, scrollLeft: scroller.scrollLeft };
  scroller.scrollLeft = 0;
  return out;
}

async function settle(page) {
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function open(browser, origin, css, { width, dark, state, savedView, scopes }) {
  const phone = width < 640;
  const page = await browser.newPage({ viewport: { width, height: 1000 }, hasTouch: phone, isMobile: false });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  // A reload under a mounted component (Vite re-optimizing a dependency it met
  // late) throws the mount away and makes every measurement after it mean
  // nothing. Count main-frame navigations: the one goto below is the only one a
  // leg may have. This does not depend on what Vite chooses to log.
  page.navigations = 0;
  page.leg = `${width}/${dark ? 'dark' : 'light'}/${state}${scopes ? `/scopes-${scopes}` : ''}${savedView ? '/saved-view' : ''}`;
  opened.push(page);
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.navigations += 1; });
  if (process.env.KEYS_DEBUG) page.on('console', (m) => console.log('console:', m.type(), m.text()));
  await page.route('**/__keys_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>App keys fixture</title>' }));
  // The page's own background reads (fetch/XHR only; module requests pass through).
  // portal#2311: the Grant-scope dialog reads the App's hosts when it opens.
  // HOSTS_ANSWER=refused|failed|empty drives the other states; default is a list.
  await page.route('**/app/apps/a1/hosts', (r) => {
    const mode = process.env.HOSTS_ANSWER ?? 'ok';
    const body = mode === 'ok'
      ? { kind: 'ok', hosts: [{ hostId: 'host-build-01', label: 'Build host', live: true }, { hostId: 'host-edge-02', label: 'Edge host', live: false }] }
      : mode === 'empty' ? { kind: 'ok', hosts: [] } : { kind: mode };
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/api/**', (r) => (['fetch', 'xhr'].includes(r.request().resourceType())
    ? r.fulfill({ contentType: 'application/json', body: '{}' }) : r.continue()));
  await page.goto(new URL('/__keys_fixture', origin).href);
  await page.evaluate(({ css, dark, savedView }) => {
    localStorage.clear();
    if (savedView) {
      const record = { id: 'wide', listKey: 'apps:keys', name: 'Wide', isDefault: false, view: { columnSizing: savedView }, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' };
      localStorage.setItem('hadron:views:v1:apps:keys', JSON.stringify([record]));
      localStorage.setItem('hadron:views:v1:active:apps:keys', 'wide');
    }
    document.head.innerHTML = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`;
    document.documentElement.classList.toggle('dark', dark);
    document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
    // The /app shell's row: same classes as src/routes/app/+layout.svelte.
    document.body.innerHTML = '<main><div class="flex gap-4 px-4 py-8 sm:gap-8 sm:px-6">'
      + '<aside class="sticky top-8 self-start w-48 shrink-0 flex-col hidden sm:flex" style="height: 600px"><nav class="text-sm">Sidebar</nav></aside>'
      + '<div class="min-w-0 flex-1" id="fixture"></div></div></main>';
  }, { css, dark, savedView });
  await page.evaluate(async ({ state, scopes }) => {
    const h = await import('/src/lib/test/fixtures/app-keys-layout-harness.ts');
    window.stopKeys = await h.mountAppKeys(document.getElementById('fixture'), { error: state === 'error', ...(scopes ? { scopes } : {}) });
  }, { state, scopes });
  await page.locator('#section-keys-body tbody tr').first().waitFor();
  if (state === 'generating') {
    await page.evaluate(async () => {
      const h = await import('/src/lib/test/fixtures/app-keys-layout-harness.ts');
      await h.beginGenerating(document.querySelector('#section-keys-body form[action="?/createKey"]'));
    });
    await page.locator('#section-keys-body form[action="?/createKey"] button[type="submit"]:disabled').waitFor();
  }
  await settle(page);
  return { page, errors };
}

// WCAG contrast of two opaque [r, g, b] colours.
const luminance = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
// Each reload of a leg's page is an unsound run (see open()), kept apart from
// the assertion failures so it can exit 3 and be reported first.
// Every page is checked once, at the end, so a leg that threw is checked too.
const opened = [];
let browser;
let thrown = null;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  {
    const probe = await browser.newPage();
    probe.navigations = 0;
    probe.leg = 'probe';
    opened.push(probe);
    probe.on('framenavigated', (f) => { if (f === probe.mainFrame()) probe.navigations += 1; });
    await probe.route('**/__keys_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>App keys fixture</title>' }));
    await probe.goto(new URL('/__keys_fixture', origin).href);
    PREVIEWS = await probe.evaluate(async () => (await import('/src/lib/test/fixtures/app-keys-layout-harness.ts')).PREVIEWS);
    await probe.close();
  }
  if (process.env.KEYS_SHOTS) await mkdir(process.env.KEYS_SHOTS, { recursive: true });

  for (const width of WIDTHS) for (const dark of [false, true]) for (const state of STATES) {
    const leg = `${width}/${dark ? 'dark' : 'light'}/${state}`;
    const { page, errors } = await open(browser, origin, css, { width, dark, state });
    try {
      const g = await page.evaluate(geometry);
      const check = (ok, msg) => { if (!ok) failures.push(`${leg}: ${msg}`); };
      check(g.pageOverflow <= 0, `page overflows horizontally by ${g.pageOverflow}px`);
      if (width < 640) check(g.coarse, 'phone leg is not (pointer: coarse)');

      // Table fills the Keys panel's content width, at every width.
      check(near(g.scroller.width, g.panelContent), `table scroller ${g.scroller.width.toFixed(1)}px ≠ panel content ${g.panelContent}px`);
      // Default sizing (960px) fits at 1440: no needless internal scroll.
      if (width === 1440) check(g.scrollerScroll <= g.scrollerClient, `internal horizontal scroll at 1440 (${g.scrollerScroll} > ${g.scrollerClient})`);
      check(['auto', 'scroll'].includes(g.scrollerOverflowX), `scroller overflow-x is ${g.scrollerOverflowX}`);

      // The create row: minimums, no overlap, inside the form.
      check(g.input.width >= 200, `input ${g.input.width.toFixed(1)}px < 200px`);
      check(g.button.height >= 44, `button ${g.button.height.toFixed(1)}px < 44px tall`);
      check(g.button.left >= g.form.left - 0.5 && g.button.right <= g.form.right + 0.5, 'button escapes the form row');
      check(g.button.right <= g.panel.right + 0.5, 'button clipped by the panel');
      const overlapX = g.button.left < g.input.right && g.input.left < g.button.right;
      const overlapY = g.button.top < g.input.bottom && g.input.top < g.button.bottom;
      check(!(overlapX && overlapY), 'button overlaps the input');
      if (g.error) check(!(g.button.left < g.error.right && g.error.left < g.button.right && g.button.top < g.error.bottom && g.error.top < g.button.bottom), 'button overlaps the error');
      const inline = overlapY;
      if (INLINE_AT.has(width)) {
        check(inline, 'create row is not inline');
        const dy = (g.button.top + g.button.height / 2) - (g.input.top + g.input.height / 2);
        check(Math.abs(dy) <= 1, `button center is ${dy.toFixed(1)}px from the input center`);
        check(g.button.left >= g.input.right, 'button is not to the right of the input');
      } else if (!inline) {
        // Stacked: the same button sits below the input (and its error), full width.
        check(g.button.top >= (g.error ?? g.input).bottom, 'stacked button is not below the input/error');
        check(near(g.button.width, g.form.width), `stacked button ${g.button.width.toFixed(1)}px ≠ row ${g.form.width.toFixed(1)}px`);
      }
      if (width <= 390) check(!inline, 'create row did not stack at a phone width');

      // States keep their label, accent fill and disabled behavior. The fill is
      // a deliberate regression pin, not derived from a token: the page sets
      // this exact #fb8500 inline, and if it is ever re-themed this value must
      // be changed on purpose, in the same PR, with the new colour's contrast.
      if (state !== 'generating') check(g.buttonBg === 'rgb(251, 133, 0)', `button fill ${g.buttonBg}`);
      if (state === 'generating') check(g.buttonDisabled && g.buttonText === 'Generating...', `generating state: ${g.buttonDisabled} "${g.buttonText}"`);
      // The disabled label stays readable: its own colours, no opacity fade (a
      // 50% fade measured 1.97:1 in dark and 1.59:1 in light), at least 3:1.
      if (state === 'generating') {
        check(g.buttonOpacity === '1', `generating button is faded (opacity ${g.buttonOpacity})`);
        const ratio = contrast(...g.buttonRgb);
        check(ratio >= 3, `generating label contrast ${ratio.toFixed(2)}:1 < 3:1 (rgb(${g.buttonRgb[0]}) on rgb(${g.buttonRgb[1]}))`);
      }
      else check(!g.buttonDisabled && g.buttonText === '+ Generate Key', `idle state: ${g.buttonDisabled} "${g.buttonText}"`);
      if (state === 'error') check(g.error !== null, 'error state rendered no alert');

      // Preview, Scopes and the actions menu stay reachable inside the scroller.
      for (const [what, sel] of [['preview', 'tbody tr:first-child td:nth-child(3) span.font-mono'], ['scopes', '[data-testid="key-scopes"]'], ['actions', 'tbody tr:last-child td:last-child button']]) {
        const r = await page.evaluate(reach, sel);
        check(r.found, `${what} cell not rendered`);
        if (r.found) check(r.left >= -1 && r.right >= -1, `${what} not reachable (left ${r.left.toFixed(1)}, right ${r.right.toFixed(1)})`);
      }
      // Masking: the cells show exactly the stored previews.
      const previews = await page.evaluate(() => {
        const panel = document.getElementById('section-keys-body');
        const col = [...panel.querySelectorAll('thead th')].findIndex((th) => th.textContent.trim().startsWith('Preview'));
        return [...panel.querySelectorAll('tbody tr')].map((tr) => tr.children[col]?.textContent.trim());
      });
      check(JSON.stringify(previews) === JSON.stringify(PREVIEWS), `previews ${JSON.stringify(previews)}`);
      // The preview is one line, whole, at every width: never broken mid-value
      // and never cut by the column; a narrow screen scrolls the table instead.
      g.previewLines.forEach((p, i) => {
        check(p !== null, `preview ${i} cell not rendered`);
        if (p) { check(p.lines === 1, `preview ${i} wraps onto ${p.lines} lines`); check(!p.clipped, `preview ${i} is cut by its column`); }
      });
      // The default leg has the Scopes column and no failed note.
      check(g.scopesColumn, 'Scopes column missing when the scopes read answered');
      check(g.note === null, 'failed note shown although the scopes read answered');
      check(errors.length === 0, `page errors: ${errors.join(' | ')}`);
      if (process.env.KEYS_SHOTS) await page.screenshot({ path: `${process.env.KEYS_SHOTS}/keys-${width}-${dark ? 'dark' : 'light'}-${state}.png`, fullPage: true });
    } finally { await page.close(); }
  }

  // The scopes read's other two answers: no Scopes column either way, and only
  // a failed read says so, in a note that keeps the prose column's width.
  for (const width of WIDTHS) for (const dark of [false, true]) for (const scopes of SCOPES_LEGS) {
    const leg = `${width}/${dark ? 'dark' : 'light'}/scopes-${scopes}`;
    const { page, errors } = await open(browser, origin, css, { width, dark, state: 'default', scopes });
    try {
      const g = await page.evaluate(geometry);
      const check = (ok, msg) => { if (!ok) failures.push(`${leg}: ${msg}`); };
      check(!g.scopesColumn, 'Scopes column shown without a scopes answer');
      if (scopes === 'failed') {
        check(g.note !== null, 'failed read rendered no note');
        if (g.note) {
          check(g.note.width <= g.proseWidth + 1, `failed note ${g.note.width.toFixed(1)}px is wider than the prose column ${g.proseWidth}px`);
          check(g.note.right <= g.panel.right + 0.5, 'failed note is clipped by the panel');
        }
      } else check(g.note === null, 'a viewer who may not see scopes got a failed note');
      check(g.pageOverflow <= 0, `page overflows horizontally by ${g.pageOverflow}px`);
      check(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    } finally { await page.close(); }
  }

  // portal#1487: the Grant scope dialog on the same real page — opened from
  // a row's ⋯ menu, real showModal in real Chromium (top layer, dimmed
  // backdrop). One leg per width/theme walks the reader's whole path:
  // attention:deliver (no host field) → host:operate (host field with its
  // helper UNDER the field) → the empty-host refusal (real client validation
  // running in the real browser: the alert renders inside the still-open
  // dialog and the submit un-sticks).
  for (const width of WIDTHS) for (const dark of [false, true]) {
    const leg = `grant/${width}/${dark ? 'dark' : 'light'}`;
    const { page, errors } = await open(browser, origin, css, { width, dark, state: 'default' });
    try {
      const check = (ok, msg) => { if (!ok) failures.push(`${leg}: ${msg}`); };
      const shot = (state) => process.env.KEYS_SHOTS
        ? page.screenshot({ path: `${process.env.KEYS_SHOTS}/grant-${width}-${dark ? 'dark' : 'light'}-${state}.png` })
        : Promise.resolve();
      await page.locator('#section-keys-body tbody tr:last-child td:last-child button').click();
      await page.getByRole('menuitem', { name: /Grant scope/ }).click();
      await page.locator('dialog[open][data-testid="grant-scope-dialog"]').waitFor();

      // attention:deliver — the default scope asks for no host, and the
      // dialog (with its backdrop) fits the viewport at every width.
      const deliver = await page.evaluate(() => {
        const d = document.querySelector('dialog[open]');
        const b = d.getBoundingClientRect();
        return {
          left: b.left, right: b.right, top: b.top, bottom: b.bottom, vw: innerWidth, vh: innerHeight,
          backdrop: getComputedStyle(d, '::backdrop').backgroundColor,
          title: d.querySelector('#grant-scope-title')?.textContent ?? '',
          preview: d.querySelector('span.font-mono')?.textContent ?? '',
          host: !!d.querySelector('input[name="hostId"]'),
          overflow: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        };
      });
      check(deliver.title === 'Grant a scope', `dialog title "${deliver.title}"`);
      check(deliver.preview === PREVIEWS[2], `dialog shows the row's key "${deliver.preview}", not ${PREVIEWS[2]}`);
      check(!deliver.host, 'attention:deliver shows a host field');
      check(deliver.left >= -0.5 && deliver.right <= deliver.vw + 0.5, `dialog escapes the viewport horizontally (${deliver.left.toFixed(1)}..${deliver.right.toFixed(1)} of ${deliver.vw})`);
      check(deliver.top >= -0.5 && deliver.bottom <= deliver.vh + 0.5, `dialog escapes the viewport vertically (${deliver.top.toFixed(1)}..${deliver.bottom.toFixed(1)} of ${deliver.vh})`);
      check(deliver.backdrop !== 'rgba(0, 0, 0, 0)', `backdrop is not dimmed (${deliver.backdrop})`);
      check(deliver.overflow <= 0, `page overflows horizontally by ${deliver.overflow}px`);
      await shot('deliver');

      // host:operate — the host field appears with its helper text UNDER the
      // field (the label stays a plain label).
      await page.selectOption('dialog[open] select[name="scope"]', 'host:operate');
      // The hosts are read when the dialog opens; wait for the answer to land.
      await page.locator('dialog[open] input[type="radio"][name="hostId"]').first().waitFor();
      const operate = await page.evaluate(() => {
        const d = document.querySelector('dialog[open]');
        const group = d.querySelector('fieldset');
        const legend = group?.querySelector('legend');
        const helper = d.querySelector('#grant-host-help');
        const gb = group?.getBoundingClientRect(), hb = helper?.getBoundingClientRect(), db = d.getBoundingClientRect();
        return {
          text: !!d.querySelector('input[type="text"][name="hostId"]'),
          radios: d.querySelectorAll('input[type="radio"][name="hostId"]').length,
          legend: legend?.textContent.trim() ?? '',
          groupBottom: gb?.bottom ?? 0, helperTop: hb?.top ?? 0, helperText: helper?.textContent ?? '',
          within: !!gb && gb.left >= db.left - 0.5 && gb.right <= db.right + 0.5,
        };
      });
      check(!operate.text, 'a free-text host field is shown');
      check(operate.radios === 2, `${operate.radios} host radios, not 2`);
      check(operate.legend === 'Host', `host legend is "${operate.legend}", not the plain "Host"`);
      check(operate.helperTop >= operate.groupBottom - 0.5, 'helper text is not under the host group');
      check(operate.helperText.includes('A host key reaches one host.'), `helper text "${operate.helperText}"`);
      check(operate.within, 'the host group escapes the dialog box');
      await shot('operate');

      // The empty-host refusal: client validation cancels the submit, the
      // server's place is taken by the local sentence, the dialog STAYS open
      // and the submit never locks on "Granting…". The harness aliases
      // $app/forms to the recorder stub (a real click is inert by design —
      // kit is not there), so this drives superforms' own recorded submit
      // callback the way kit would, then flushes the macrotask superforms
      // renders its validation on.
      const refusal = await page.evaluate(async () => {
        const { submitEnhanced } = await import('/src/lib/test/stubs/app-forms.ts');
        const d = document.querySelector('dialog[open]');
        const { cancelled } = await submitEnhanced(d.querySelector('form'));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const alert = d.querySelector('[data-testid="grant-scope-error"]');
        const ab = alert.getBoundingClientRect(), db = d.getBoundingClientRect();
        const submit = [...d.querySelectorAll('button')].find((b) => b.type === 'submit');
        return {
          cancelled, text: alert.textContent, open: d.open, disabled: submit.disabled,
          within: ab.left >= db.left - 0.5 && ab.right <= db.right + 0.5,
          overflow: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        };
      });
      check(refusal.cancelled, 'the empty-host grant was not cancelled client-side');
      check(refusal.open, 'the dialog closed on the refused submit');
      check(refusal.text.includes('Name the host this key may operate.'), `refusal text "${refusal.text}"`);
      check(refusal.within, 'the refusal text escapes the dialog box');
      check(!refusal.disabled, 'the submit stuck on "Granting…"');
      check(refusal.overflow <= 0, `page overflows horizontally by ${refusal.overflow}px`);
      await shot('refusal');

      // hadron-portal#2688: grant:read — the third scope asks for no host
      // either, and its explanation sits UNDER the field it explains (the
      // same rule as the host helper), inside the dialog at every width.
      await page.selectOption('dialog[open] select[name="scope"]', 'grant:read');
      const read = await page.evaluate(() => {
        const d = document.querySelector('dialog[open]');
        const helper = d.querySelector('#grant-scope-read-help');
        const select = d.querySelector('#grant-scope');
        const sb = select.getBoundingClientRect(), hb = helper?.getBoundingClientRect();
        const b = d.getBoundingClientRect();
        return {
          host: !!d.querySelector('input[name="hostId"]'),
          helperText: helper?.textContent ?? '',
          helperTop: hb?.top ?? 0, selectBottom: sb.bottom,
          within: !!hb && hb.left >= b.left - 0.5 && hb.right <= b.right + 0.5,
          overflow: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        };
      });
      check(!read.host, 'grant:read shows a host field');
      check(read.helperText.includes('only the memories a memory.read grant names'), `grant:read helper text "${read.helperText}"`);
      check(read.helperTop >= read.selectBottom - 0.5, 'the grant:read helper is not under the scope field');
      check(read.within, 'the grant:read helper escapes the dialog box');
      check(read.overflow <= 0, `page overflows horizontally by ${read.overflow}px`);
      await shot('read');

      // portal#1487 review (real Chromium): every close path — the Cancel
      // button AND Escape, by mouse AND by keyboard — restores focus to the
      // row's ⋯ trigger, never to <body>. The {#if} unmounts the node before
      // the action's destroy() runs, so the browser's own close() restore
      // fails on a detached dialog; the menu hands its own trigger to
      // onselect and the action refocuses that element on teardown.
      const trigger = '#section-keys-body tbody tr:last-child button[aria-label^="Actions for key"]';
      const focusAfterClose = async () => {
        await page.locator('dialog[data-testid="grant-scope-dialog"]').waitFor({ state: 'detached' });
        return page.evaluate((sel) => ({
          onTrigger: document.activeElement === document.querySelector(sel),
          onBody: document.activeElement === document.body || document.activeElement === null,
        }), trigger);
      };
      await page.locator('dialog[open] button', { hasText: 'Cancel' }).click();
      const afterCancel = await focusAfterClose();
      check(afterCancel.onTrigger && !afterCancel.onBody, `focus after Cancel is ${afterCancel.onTrigger ? 'the ⋯ trigger' : afterCancel.onBody ? '<body>' : 'elsewhere'}`);
      await page.locator(trigger).click();
      await page.getByRole('menuitem', { name: /Grant scope/ }).click();
      await page.locator('dialog[open][data-testid="grant-scope-dialog"]').waitFor();
      await page.keyboard.press('Escape');
      const afterEscape = await focusAfterClose();
      check(afterEscape.onTrigger && !afterEscape.onBody, `focus after Escape is ${afterEscape.onTrigger ? 'the ⋯ trigger' : afterEscape.onBody ? '<body>' : 'elsewhere'}`);
      // The same chain by KEYBOARD ONLY: Enter on the trigger opens the menu
      // (it focuses its first item), ArrowDown reaches Grant scope, Enter
      // chooses it, Escape closes. This guards keyboard open + Escape close
      // end to end: focus must be back on the trigger, not <body>. Each press
      // waits for the focus it depends on, so a timing or menu-order change
      // cannot make the second Enter toggle the menu shut.
      await page.locator(trigger).focus();
      await page.keyboard.press('Enter');
      await page.locator('[role="menuitem"]:focus').first().waitFor();
      await page.keyboard.press('ArrowDown');
      await page.locator('[role="menuitem"]:focus', { hasText: /Grant scope/ }).waitFor();
      await page.keyboard.press('Enter');
      await page.locator('dialog[open][data-testid="grant-scope-dialog"]').waitFor();
      await page.keyboard.press('Escape');
      const afterKeyEscape = await focusAfterClose();
      check(afterKeyEscape.onTrigger && !afterKeyEscape.onBody, `focus after keyboard Escape is ${afterKeyEscape.onTrigger ? 'the ⋯ trigger' : afterKeyEscape.onBody ? '<body>' : 'elsewhere'}`);
      check(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    } finally { await page.close(); }
    // A keyed row normally survives the success path's invalidation, so a
    // detached trigger is the defensive case. Removing the row outright
    // stands in for it: the teardown owes a landing spot, the App Keys
    // section's toggle (#section-keys-toggle, a real control where the list sits), never <body>. tr.remove()
    // mutates Svelte-owned DOM behind the keyed {#each}, so this leg gets a page
    // of its own: nothing before or after it can rely on that table, and no
    // ordering convention is needed.
    {
      const detached = await open(browser, origin, css, { width, dark, state: 'default' });
      try {
        const check = (ok, msg) => { if (!ok) failures.push(`${leg}/detached-trigger: ${msg}`); };
        const trigger = '#section-keys-body tbody tr:last-child button[aria-label^="Actions for key"]';
        await detached.page.locator(trigger).click();
        await detached.page.getByRole('menuitem', { name: /Grant scope/ }).click();
        await detached.page.locator('dialog[open][data-testid="grant-scope-dialog"]').waitFor();
        await detached.page.evaluate((sel) => document.querySelector(sel)?.closest('tr')?.remove(), trigger);
        await detached.page.keyboard.press('Escape');
        await detached.page.locator('dialog[data-testid="grant-scope-dialog"]').waitFor({ state: 'detached' });
        const fallback = await detached.page.evaluate(() => ({
          id: document.activeElement?.id ?? '',
          onBody: document.activeElement === document.body || document.activeElement === null,
        }));
        check(fallback.id === 'section-keys-toggle' && !fallback.onBody, `focus after a detached trigger is ${fallback.id ? `#${fallback.id}` : fallback.onBody ? '<body>' : 'elsewhere'}`);
        check(detached.errors.length === 0, `page errors: ${detached.errors.join(' | ')}`);
      } finally { await detached.page.close(); }
    }
  }

  // portal#2319: the Revoke scope dialog on the same real page. The row that
  // holds two scopes opens a dialog with a picker of exactly those; focus lands
  // on the picker, Escape and Cancel return it to the row's ⋯ trigger, and a
  // row with no scope shows the reason as visible text in a disabled item.
  for (const width of WIDTHS) for (const dark of [false, true]) {
    const leg = `revoke/${width}/${dark ? 'dark' : 'light'}`;
    const { page, errors } = await open(browser, origin, css, { width, dark, state: 'default' });
    try {
      const check = (ok, msg) => { if (!ok) failures.push(`${leg}: ${msg}`); };
      const shot = (state) => process.env.KEYS_SHOTS
        ? page.screenshot({ path: `${process.env.KEYS_SHOTS}/revoke-${width}-${dark ? 'dark' : 'light'}-${state}.png` })
        : Promise.resolve();
      const heldRow = page.locator('#section-keys-body tbody tr', { hasText: 'production-backend-router' });
      const emptyRow = page.locator('#section-keys-body tbody tr', { hasText: 'key-1' });
      const trigger = heldRow.locator('button[aria-label^="Actions for key"]');

      // The empty key: disabled, with the reason as text the item points at.
      await emptyRow.locator('button[aria-label^="Actions for key"]').click();
      const disabled = await page.evaluate(() => {
        const item = [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes('Revoke scope'));
        const hint = document.getElementById(item.getAttribute('aria-describedby') ?? '');
        const r = item.getBoundingClientRect();
        return { disabled: item.getAttribute('aria-disabled'), hint: hint?.textContent ?? null, right: r.right, vw: window.innerWidth };
      });
      check(disabled.disabled === 'true', 'Revoke scope is not disabled for a key with no scope');
      check(disabled.hint === 'This key holds no scope to revoke.', `disabled hint "${disabled.hint}"`);
      check(disabled.right <= disabled.vw + 0.5, 'the disabled item is clipped by the viewport');
      await shot('menu-disabled');
      await page.keyboard.press('Escape');

      await trigger.click();
      await page.getByRole('menuitem', { name: /Revoke scope/ }).click();
      await page.locator('dialog[open][data-testid="revoke-scope-dialog"]').waitFor();
      const d = await page.evaluate(() => {
        const dlg = document.querySelector('dialog[open]');
        const b = dlg.getBoundingClientRect();
        const sel = dlg.querySelector('select[name="scope"]');
        const help = dlg.querySelector('#revoke-scope-help').getBoundingClientRect();
        const buttons = [...dlg.querySelectorAll('button')].map((x) => x.textContent.trim());
        return {
          title: dlg.querySelector('#revoke-scope-title')?.textContent ?? '',
          options: [...sel.options].map((o) => o.value),
          focused: document.activeElement === sel,
          fits: b.left >= -0.5 && b.right <= window.innerWidth + 0.5 && b.top >= -0.5 && b.bottom <= window.innerHeight + 0.5,
          helpBelow: help.top >= sel.getBoundingClientRect().bottom - 0.5,
          buttons,
          overflow: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
        };
      });
      check(d.title === 'Revoke a scope', `dialog title "${d.title}"`);
      check(d.options.join(',') === 'attention:deliver,host:operate', `picker offers ${d.options.join(',')}`);
      check(d.focused, 'focus did not land on the picker');
      check(d.fits, 'the dialog does not fit the viewport');
      check(d.helpBelow, 'the consequence text is not under the picker');
      check(d.buttons.join('|') === 'Cancel|Revoke', `buttons ${d.buttons.join('|')}`);
      check(d.overflow <= 0, `page overflows horizontally by ${d.overflow}px`);
      await shot('dialog');

      const focusAfterClose = async () => {
        await page.locator('dialog[data-testid="revoke-scope-dialog"]').waitFor({ state: 'detached' });
        return page.evaluate(() => ({
          label: document.activeElement?.getAttribute('aria-label') ?? '',
          onBody: document.activeElement === document.body || document.activeElement === null,
        }));
      };
      await page.keyboard.press('Escape');
      const afterEscape = await focusAfterClose();
      check(!afterEscape.onBody && afterEscape.label.startsWith('Actions for key'), `focus after Escape is ${afterEscape.onBody ? '<body>' : `"${afterEscape.label}"`}`);
      await trigger.click();
      await page.getByRole('menuitem', { name: /Revoke scope/ }).click();
      await page.locator('dialog[open][data-testid="revoke-scope-dialog"]').waitFor();
      await page.locator('dialog[open] button', { hasText: 'Cancel' }).click();
      const afterCancel = await focusAfterClose();
      check(!afterCancel.onBody && afterCancel.label.startsWith('Actions for key'), `focus after Cancel is ${afterCancel.onBody ? '<body>' : `"${afterCancel.label}"`}`);
      check(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    } finally { await page.close(); }
  }

  // List chrome still works on the widened table (once, at desktop).
  if (WIDTHS.includes(1440)) {
    const { page, errors } = await open(browser, origin, css, { width: 1440, dark: false, state: 'default' });
    try {
      const rows = () => page.locator('#section-keys-body tbody tr').count();
      await page.locator('#section-keys-body [data-testid="table-header-toggle"]').click();
      const search = page.getByRole('textbox', { name: 'Search app keys' });
      await search.fill('router');
      await page.waitForFunction(() => document.querySelectorAll('#section-keys-body tbody tr').length === 1);
      assert.equal(await rows(), 1);
      await search.fill('');
      await page.waitForFunction(() => document.querySelectorAll('#section-keys-body tbody tr').length === 3);
      assert.ok(await page.locator('#section-keys-body [data-testid="table-footer"]').count() === 1, 'pagination footer present');
      assert.ok(await page.locator('#section-keys-body [data-testid="table-header"]').locator('summary').filter({ hasText: /Columns/ }).count() === 1, 'column toggle present');
      const header = await page.evaluate(() => { const h = document.querySelector('#section-keys-body [data-testid="table-header"]').getBoundingClientRect(); const s = document.querySelector('#section-keys-body [data-testid="data-table-scroller"]').getBoundingClientRect(); return { h: h.width, s: s.width }; });
      assert.ok(near(header.h, header.s), `open table header ${header.h}px matches the table ${header.s}px`);
      const label = page.locator('#section-keys-body th').filter({ hasText: /^Name/ });
      await label.click();
      assert.ok(['ascending', 'descending'].includes(await label.getAttribute('aria-sort')), 'Name header sorts');
      assert.equal(errors.length, 0, `page errors: ${errors.join(' | ')}`);
    } catch (e) {
      // Only a failed assertion is a verdict. A Playwright timeout, a closed
      // page or a browser crash is the harness failing, so it propagates to
      // the outer catch and exits UNSOUND (3), never the 1 a killed mutant gives.
      if (!(e instanceof assert.AssertionError)) throw e;
      failures.push(`1440/chrome: ${e.message}`);
    } finally { await page.close(); }

    // A deliberately wide saved view keeps its widths and scrolls; nothing clamps it.
    const wide = await open(browser, origin, css, { width: 1440, dark: false, state: 'default', savedView: { label: 700, scopes: 400 } });
    try {
      const g = await wide.page.evaluate(() => {
        const s = document.querySelector('#section-keys-body [data-testid="data-table-scroller"]');
        const th = [...s.querySelectorAll('th')].find((t) => t.textContent.trim().startsWith('Name'));
        return { label: th.getBoundingClientRect().width, scroll: s.scrollWidth, client: s.clientWidth, pageOverflow: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth };
      });
      if (!near(g.label, 700)) failures.push(`1440/saved-wide: Name column ${g.label}px, saved 700px`);
      if (!(g.scroll > g.client)) failures.push('1440/saved-wide: wide saved view does not scroll internally');
      if (g.pageOverflow > 0) failures.push(`1440/saved-wide: page overflows by ${g.pageOverflow}px`);
      const r = await wide.page.evaluate(reach, 'tbody tr:last-child td:last-child button');
      if (!(r.found && r.left >= -1 && r.right >= -1)) failures.push('1440/saved-wide: actions not reachable');
      if (wide.errors.length) failures.push(`1440/saved-wide: page errors: ${wide.errors.join(' | ')}`);
    } finally { await wide.page.close(); }
  }
} catch (e) {
  thrown = e;
} finally {
  await browser?.close();
  await server.close();
}

// Soundness first: an unapplied mutant or a reload means the verdict below is
// not about the page, and it must not look like a mutant being killed. This
// comes before a thrown error too, since a reload is what makes a leg throw.
const reloads = opened.filter((pg) => pg.navigations !== 1).map((pg) => `${pg.leg}: page navigated ${pg.navigations} times (expected 1)`);
if (mutantFailure) unsound(mutantFailure);
if (reloads.length) unsound(`the page reloaded under a leg (a dependency Vite met late? run again from a cold cache)\n  ${reloads.join('\n  ')}`);
if (mutantName && !mutantApplied && !thrown) unsound(`mutant ${mutantName} never reached the page source`);
// An error the harness itself threw (timeout, browser crash, a mutant that
// does not compile) is not a verdict either: left to propagate it exits 1,
// the code a killed mutant gives, so it would read as a kill.
if (thrown) unsound(`harness error: ${thrown.stack ?? thrown.message ?? thrown}`);
if (failures.length) {
  console.error(`FAIL (${failures.length})${mutantName ? ` with mutant ${mutantName}` : ''}:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`PASS: app keys layout${mutantName ? ` (mutant ${mutantName} survived!)` : ''} — ${WIDTHS.length} widths × 2 themes × (${STATES.length} states + ${SCOPES_LEGS.length} scopes answers) + grant dialog (${WIDTHS.length} widths × 2 themes × deliver/operate/read/refusal) + revoke dialog (${WIDTHS.length} widths × 2 themes)`);
if (mutantName) process.exit(2);
