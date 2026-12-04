// portal#2961 (from #2943): the NodeList Type cell at 390px, in real Chromium with the compiled app.css.
// The class-name pins in NodeList.class-2695.client.test.ts cannot see a fixed column width or an ancestor's overflow
// clipping the badge, because jsdom paints nothing. So: scroll the table until the Type cell is in view and check that
// the class badge and the type text really come into view, whole, inside their cell, and are the element a hit test
// finds at three points of their own box (an overflow-clipping ancestor or a neighbouring cell painting over them
// makes a sample miss; the messages report the samples, not a cause). A hit test is a sampled proxy for visible occlusion, not a pixel check: the screenshots
// (CELL_SHOTS=<dir>) are the visual evidence, and the QA seat looks at them.
// Synthetic data only. Setup: pnpm exec playwright install chromium. Run: pnpm test:node-list-type-cell-layout
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
const failures = [];
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  const cssUrl = new URL('src/app.css?direct', origin).href;
  assert.equal(cssResponse.status, 200, `${cssUrl} was not served (HTTP ${cssResponse.status}), so the page would run unstyled`);
  assert.match(cssResponse.headers.get('content-type') ?? '', /^text\/css(\s*;|$)/i, `${cssUrl} (HTTP ${cssResponse.status}) was served as ${cssResponse.headers.get('content-type')}, not text/css`);
  const css = await cssResponse.text();
  assert.ok(css.trim().length > 0, `${cssUrl} (HTTP ${cssResponse.status}) came back with an empty body`);
  browser = await chromium.launch({ headless: true });
  for (const dark of [false, true]) {
    const label = `390x844 ${dark ? 'dark' : 'light'}`;
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route('**/__type_cell_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>type cell</title>' }));
    await page.goto(new URL('/__type_cell_fixture', origin).href);
    await page.evaluate(({ css, dark }) => {
      document.head.innerHTML = '';
      document.body.innerHTML = `<style>${css}</style><main id="app" class="p-4"></main>`;
      document.documentElement.classList.toggle('dark', dark);
      document.body.className = 'bg-white dark:bg-zinc-950';
    }, { css, dark });
    await page.evaluate(async () => { const m = await import('/src/lib/test/fixtures/node-list-type-cell-harness.ts'); m.mountTypeCells(document.getElementById('app')); });
    await page.waitForSelector('[data-testid="node-class-badge"]');
    const rowCount = await page.locator('tbody tr').count();
    if (rowCount !== 2) failures.push(`${label}: the fixture must render exactly the short and the long row, got ${rowCount}`);
    const scroller = page.locator('table').locator('xpath=..');
    const overflows = await scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    if (!overflows) failures.push(`${label}: the table must overflow horizontally at 390px, else this proves nothing`);

    for (const [rowIndex, row] of ['short', 'long'].entries()) {
      // Scroll the table so the row's Type cell is as far into view as it can be.
      await page.evaluate((rowIndex) => {
        const tr = document.querySelectorAll('tbody tr')[rowIndex];
        const td = tr.querySelector('[data-testid="node-class-badge"]').closest('td');
        const sc = document.querySelector('table').parentElement;
        const s = sc.getBoundingClientRect(), t = td.getBoundingClientRect();
        sc.scrollLeft += t.left - s.left - 8;
      }, rowIndex);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const m = await page.evaluate((rowIndex) => {
        const tr = document.querySelectorAll('tbody tr')[rowIndex];
        const badge = tr.querySelector('[data-testid="node-class-badge"]');
        const td = badge.closest('td');
        const chip = [...td.querySelectorAll('span')].find((s) => s.title && s.title !== '' && s.getAttribute('title') === s.textContent);
        const sc = document.querySelector('table').parentElement.getBoundingClientRect();
        const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        const topmost = (el) => {
          const r = el.getBoundingClientRect(), y = (r.top + r.bottom) / 2;
          // The left edge, centre and right edge of the element, each inset by a pixel.
          return [r.left + 1, (r.left + r.right) / 2, r.right - 1].map((x) => { const hit = document.elementFromPoint(x, y); return !!hit && el.contains(hit); });
        };
        return {
          badge: rect(badge), chip: chip ? rect(chip) : null, td: rect(td), sc,
          badgeText: badge.textContent, badgeScroll: [badge.scrollWidth, badge.clientWidth],
          badgeTopmost: topmost(badge), chipTopmost: chip ? topmost(chip) : null,
          chipText: chip ? chip.textContent : null,
          chipTruncated: chip ? chip.scrollWidth > chip.clientWidth + 1 : null,
        };
      }, rowIndex);
      const inView = (r) => r.left >= m.sc.left - 0.5 && r.right <= m.sc.right + 0.5;
      if (!inView(m.badge)) failures.push(`${label} ${row}: the class badge is not inside the scrolled table ${JSON.stringify({ badge: m.badge, sc: m.sc })}`);
      if (m.badge.right > m.td.right + 0.5) failures.push(`${label} ${row}: the badge spills past its cell ${JSON.stringify({ badge: m.badge, td: m.td })}`);
      if (m.badgeScroll[0] > m.badgeScroll[1] + 1) failures.push(`${label} ${row}: the badge text "${m.badgeText}" is cut inside the badge ${JSON.stringify(m.badgeScroll)}`);
      if (!m.badgeTopmost.every(Boolean)) failures.push(`${label} ${row}: the hit test at the badge's [left, centre, right] samples returned ${JSON.stringify(m.badgeTopmost)} (false = another element is at that point)`);
      const wantType = row === 'short' ? 'system' : 'decision-record-with-a-long-name';
      if (m.chipText !== wantType) failures.push(`${label} ${row}: row ${rowIndex} shows type "${m.chipText}", expected "${wantType}" (fixture order changed?)`);
      if (!m.chip) failures.push(`${label} ${row}: the type chip was not found`);
      else {
        if (!inView(m.chip)) failures.push(`${label} ${row}: the type text is not inside the scrolled table ${JSON.stringify({ chip: m.chip, sc: m.sc })}`);
        if (m.chip.right > m.td.right + 0.5) failures.push(`${label} ${row}: the type chip box extends past its cell ${JSON.stringify({ chip: m.chip, td: m.td })}`);
        if (!m.chipTopmost.every(Boolean)) failures.push(`${label} ${row}: the hit test at the type text's [left, centre, right] samples returned ${JSON.stringify(m.chipTopmost)} (false = another element is at that point)`);
        if (row === 'long' && !m.chipTruncated) failures.push(`${label} long: the long type should truncate inside its cell, not widen it`);
        if (row === 'short' && m.chipTruncated) failures.push(`${label} short: the short type "system" must fit whole, but its text overflows the chip`);
      }
      console.log(JSON.stringify({ label, row, badge: m.badge, chip: m.chip, td: m.td, truncated: m.chipTruncated }));
    }
    if (process.env.CELL_SHOTS) await page.screenshot({ path: `${process.env.CELL_SHOTS}/type-cell-${dark ? 'dark' : 'light'}.png` });
    await page.close();
  }
} finally { await browser?.close(); await server.close(); }
assert.deepEqual(failures, [], failures.join('\n'));
console.log('node list type cell layout ok');
