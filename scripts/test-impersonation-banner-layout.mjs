// portal#3132: the impersonation banner stays readable at phone width.
// Real Chromium, compiled app CSS, the REAL src/lib/components/ImpersonationBanner.svelte, synthetic names only
// (src/lib/test/fixtures/impersonation-banner-harness.ts). Before the fix the banner was one non-wrapping
// flex row: a long name pushed the page sideways (up to 192px at 320) and the part past the left edge,
// "Viewing as" included, could not be scrolled to.
//
// Run:   pnpm test:impersonation-banner-layout
// Knobs: BANNER_MUTANT=<name> (apply one source mutant; the run must FAIL), BANNER_SHOTS=<dir>.
// Exit codes: 0 pass; 1 an assertion failed (with a mutant: KILLED, the wanted result); 2 a mutant
// SURVIVED; 3 the run itself is unsound (bad knob, a mutant that did not apply, a reload under a leg).
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';
import { ViteReloadError, watchViteReloads } from './lib/vite-reload-guard.mjs';


const MUTANTS = {
  // the old single non-wrapping row
  'no-wrap': [[/ flex-wrap /, ' ']],
  // long unbroken words may no longer break inside the warning
  'no-break': [[/ \[overflow-wrap:anywhere\]/, '']],
  // the separator dot shows on a phone, where it can start a line
  'dot-on-phone': [[/class="hidden sm:inline"/, 'class="inline"']],
  // NOT mutants: dropping `whitespace-nowrap` from the countdown or the Stop button, or `shrink-0` from its form,
  // survives, because both are narrower than the 288px a 320px phone leaves them, so nothing makes them wrap.
  // They stay in the markup as guards for a longer translation, not because a measurement here needs them.
};
const mutantName = process.env.BANNER_MUTANT ?? null;
const PAGE = /\/components\/ImpersonationBanner\.svelte$/;
const stub = (name) => resolve('src/lib/test/stubs', name);
const HARNESS = '/src/lib/test/fixtures/impersonation-banner-harness.ts';
const NAMES = {
  short: 'Sample User',
  spaced: 'Alexandria Montgomery-Featherstonehaugh Jr',
  handle: '@' + 'x'.repeat(55),
};
const SHORT_HEIGHT = { 320: 137, 390: 97 }; // what the short name takes today (the issue's measurement)

const UNSOUND = 3;
const unsound = (msg) => { console.error(`UNSOUND: ${msg}`); process.exit(UNSOUND); };
if (mutantName && !MUTANTS[mutantName]) unsound(`BANNER_MUTANT must be one of ${Object.keys(MUTANTS).join(', ')}`);
let mutantApplied = false;
let mutantFailure = null;

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-impersonation-banner-layout',
  optimizeDeps: { entries: ['src/lib/test/fixtures/impersonation-banner-harness.ts'], include: ['@sveltejs/kit'] },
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
  // The mutant plugin runs BEFORE svelte() so its patterns match the component's source, not the compiled module.
  plugins: [{
    name: 'impersonation-banner-mutant',
    enforce: 'pre',
    transform(code, id) {
      if (!mutantName || !PAGE.test(id.split('?')[0])) return null;
      let out = code;
      for (const [from, to] of MUTANTS[mutantName]) {
        if (!from.test(out)) { mutantFailure = `mutant ${mutantName} did not apply: ${from}`; throw new Error(mutantFailure); }
        out = out.replace(from, () => to);
      }
      mutantApplied = true;
      return out;
    },
  }, tailwindcss(), svelte()],
});

const failures = [];
const opened = [];
const reloads = watchViteReloads(server);
let browser;
let thrown = null;

// Everything is measured in the page, against the viewport and the banner's own box.
function measure() {
  const banner = document.querySelector('#fixture > div');
  const vw = document.documentElement.clientWidth;
  const box = banner.getBoundingClientRect();
  let leftMost = Infinity; let rightMost = -Infinity;
  for (const el of [banner, ...banner.querySelectorAll('*')]) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    leftMost = Math.min(leftMost, r.left); rightMost = Math.max(rightMost, r.right);
  }
  const stop = banner.querySelector('button');
  const sb = stop.getBoundingClientRect();
  const expiry = banner.querySelector('[aria-live="off"]');
  const range = document.createRange(); range.selectNodeContents(expiry);
  const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
  const dot = banner.querySelector('[aria-hidden="true"]');
  const strong = banner.querySelector('strong');
  return {
    pageOverflow: document.documentElement.scrollWidth - vw,
    left: leftMost, over: rightMost - vw,
    height: box.height,
    stopVisible: sb.left >= 0 && sb.right <= vw && sb.width >= stop.scrollWidth - 1,
    stopWidth: sb.width, stopScroll: stop.scrollWidth,
    expiryLines: tops.size,
    dotShown: dot ? getComputedStyle(dot).display !== 'none' : /^·/.test(expiry.textContent.trim()),
    nameBroken: strong.getBoundingClientRect().height > 0,
    text: banner.textContent.replace(/\s+/g, ' ').trim(),
    alertOnlyWarning: !banner.querySelector('[role="alert"]').textContent.includes('expires'),
    liveOff: expiry.getAttribute('aria-live') === 'off' && !expiry.closest('[role="alert"]'),
    formAction: banner.querySelector('form').getAttribute('action'),
    formMethod: banner.querySelector('form').method,
  };
}

const settle = (page) => page.evaluate(async () => {
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 5000))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
});

try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  if (process.env.BANNER_SHOTS) await mkdir(process.env.BANNER_SHOTS, { recursive: true });
  for (const width of [320, 390, 430, 1280]) for (const dark of [false, true]) for (const [kind, name] of Object.entries(NAMES)) {
    const leg = `${width}/${dark ? 'dark' : 'light'}/${kind}`;
    const page = await browser.newPage({ viewport: { width, height: 700 }, hasTouch: width < 600 });
    opened.push(page);
    const errors = [];
    page.navigations = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.navigations += 1; });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204 }));
    await page.route('**/__banner_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Banner fixture</title>' }));
    await page.goto(new URL('/__banner_fixture', origin).href);
    await page.evaluate(({ css, dark }) => {
      document.head.innerHTML = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`;
      document.documentElement.classList.toggle('dark', dark);
      document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
      document.body.innerHTML = '<div id="fixture"></div><main class="p-4">Page content</main>';
    }, { css, dark });
    await page.evaluate(async ({ harness, name }) => {
      const h = await import(/* @vite-ignore */ harness);
      window.stopBanner = h.mountBanner(document.getElementById('fixture'), name, 3_600_000);
    }, { harness: HARNESS, name });
    await page.locator('#fixture > div').waitFor();
    await settle(page);
    if (process.env.BANNER_SHOTS) await page.screenshot({ path: `${process.env.BANNER_SHOTS}/banner-${leg.replaceAll('/', '-')}.png` });
    const m = await page.evaluate(measure);
    const check = (ok, msg) => { if (!ok) failures.push(`${leg}: ${msg}`); };
    check(m.text.includes(name), `the full name is missing from the banner: ${m.text}`);
    check(m.pageOverflow <= 0, `the page scrolls sideways by ${m.pageOverflow}px`);
    check(m.left >= -0.5, `banner content starts ${(-m.left).toFixed(1)}px left of the viewport`);
    check(m.over <= 0.5, `banner content ends ${m.over.toFixed(1)}px past the viewport`);
    check(m.stopVisible, `Stop impersonating is clipped or squeezed (${m.stopWidth.toFixed(0)}px of ${m.stopScroll}px)`);
    check(m.expiryLines === 1, `the countdown wraps over ${m.expiryLines} lines`);
    if (width < 640) check(!m.dotShown, 'the separator dot shows on a phone, where it can start a line');
    if (kind === 'short' && SHORT_HEIGHT[width]) check(m.height <= SHORT_HEIGHT[width] + 0.5, `the banner is ${m.height.toFixed(0)}px tall, taller than today's ${SHORT_HEIGHT[width]}px`);
    if (width === 1280) check(m.height < 60, `at 1280 the banner is ${m.height.toFixed(0)}px tall, not one row`);
    check(m.alertOnlyWarning && m.liveOff, 'the alert must wrap only the static warning and the countdown stay aria-live=off outside it');
    check(m.formAction === '/app/impersonation/stop' && m.formMethod === 'post', `the Stop form posts to ${m.formAction}`);
    check(errors.length === 0, `page errors: ${errors.join('; ')}`);
    // Keyboard: the button is reachable by Tab and takes focus.
    await page.keyboard.press('Tab');
    check(await page.evaluate(() => document.activeElement?.tagName === 'BUTTON'), 'Tab does not reach the Stop button');
    console.log(`${leg}: ${m.height.toFixed(0)}px tall, overflow ${Math.max(m.pageOverflow, 0)}px`);
    await page.evaluate(() => window.stopBanner?.());
  }
} catch (e) { thrown = e; } finally {
  for (const p of opened) if (p.navigations > 1) failures.unshift(`UNSOUND reload: ${p.navigations} navigations`);
  await browser?.close();
  await server.close();
}
if (mutantName && !mutantApplied) unsound(mutantFailure ?? `mutant ${mutantName} never applied`);
if (opened.some((p) => p.navigations > 1)) unsound('a page reloaded under a leg (late dependency optimisation); re-run');
if (thrown instanceof ViteReloadError) unsound(thrown.message);
if (thrown) { if (mutantName) { console.log(`KILLED ${mutantName}: ${thrown.message}`); process.exit(1); } console.error(thrown); process.exit(1); }
if (failures.length) { for (const f of failures) console.error(`FAIL ${f}`); if (mutantName) console.log(`KILLED ${mutantName}`); process.exit(1); }
if (mutantName) { console.error(`SURVIVED ${mutantName}`); process.exit(2); }
console.log('impersonation banner layout: all legs pass');
