// portal#3029: the keyboard focus ring on the shared ViewToggle was clipped by the group's `overflow-hidden`
// (the default outline is drawn OUTSIDE the button). jsdom paints nothing, so this is real browsers with the
// compiled app CSS. For each toggle button reached by Tab it asserts the focus ring lies inside the group's
// box (so `overflow-hidden` cannot clip it), is at least 2px wide and is not transparent.
// VIEW_TOGGLE_SHOTS=<dir> writes before/after-style screenshots; VIEW_TOGGLE_BROWSERS=chromium,firefox picks engines.
// Setup: pnpm exec playwright install chromium   Run: pnpm test:view-toggle-focus
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium, firefox } from 'playwright';

const shots = process.env.VIEW_TOGGLE_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const engines = { chromium, firefox };
const wanted = (process.env.VIEW_TOGGLE_BROWSERS ?? 'chromium').split(',');
const alias = { $lib: resolve('src/lib') };
const server = await createServer({ configFile: false, plugins: [tailwindcss(), svelte()], resolve: { alias, dedupe: ['svelte'], conditions: ['browser'] }, server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  for (const name of wanted) {
    browser = await engines[name].launch({ headless: true });
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
      await page.route('**/__view_toggle', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
      for (let attempt = 0; ; attempt++) {
        try {
          await page.goto(new URL('/__view_toggle', origin).href);
          await page.evaluate(({ css, theme }) => {
            document.documentElement.classList.toggle('dark', theme === 'dark');
            document.body.innerHTML = `<style>${css}</style><main style="margin:24px"><div id="fixture"></div></main>`;
            document.body.style.background = theme === 'dark' ? '#09090b' : '#fafafa';
          }, { css, theme });
          await page.evaluate(async () => { (await import('/src/lib/test/fixtures/view-toggle-harness.ts')).mountViewToggle(document.getElementById('fixture')); });
          break;
        } catch (error) {
          if (attempt >= 2 || !/effect_orphan|Execution context was destroyed|navigation/i.test(String(error))) throw error;
        }
      }
      const group = page.locator('[role="group"]');
      for (const index of [0, 1]) {
        await page.keyboard.press('Tab');
        const button = page.locator('[role="group"] button').nth(index);
        assert.equal(await button.evaluate((el) => el === document.activeElement), true, `${name}/${theme}: Tab ${index + 1} focuses button ${index}`);
        const ring = await button.evaluate((el) => {
          const s = getComputedStyle(el), r = el.getBoundingClientRect(), g = el.parentElement.getBoundingClientRect();
          const width = parseFloat(s.outlineWidth) || 0, offset = parseFloat(s.outlineOffset) || 0;
          const grow = s.outlineStyle === 'none' ? 0 : width + offset;
          return { visible: s.outlineStyle !== 'none' && width >= 2 && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.outlineColor), width, offset,
            left: r.left - grow - g.left, right: g.right - (r.right + grow), top: r.top - grow - g.top, bottom: g.bottom - (r.bottom + grow) };
        });
        if (shots) await group.screenshot({ path: `${shots}/${name}-${theme}-button${index}.png` });
        if (process.env.VIEW_TOGGLE_SHOTS_ONLY) continue; // evidence run on an unfixed tree: capture, do not assert
        assert.ok(ring.visible, `${name}/${theme}: button ${index} shows a focus-visible ring of at least 2px (got ${JSON.stringify(ring)})`);
        // Group border is 1px and the clip is at its padding box: the ring must start at or inside that box.
        for (const side of ['left', 'right', 'top', 'bottom']) {
          const edgeIsShared = (index === 0 && side === 'right') || (index === 1 && side === 'left');
          if (edgeIsShared) continue; // the neighbour's side: not clipped by the group, only overlapped.
          assert.ok(ring[side] >= -0.01, `${name}/${theme}: button ${index} ring crosses the group's ${side} edge by ${(-ring[side]).toFixed(1)}px, so overflow-hidden clips it`);
        }
      }
      await page.close();
    }
    await browser.close(); browser = undefined;
  }
  console.log(`view-toggle focus ring: ok (${wanted.join(', ')})`);
} finally { await browser?.close(); await server.close(); }
