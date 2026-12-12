import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { watchViteReloads } from './lib/vite-reload-guard.mjs';
// portal#2744 items 3 and 6: the report shows a short list whole (no inner scroller, no horizontal overflow), keeps
// pagination for a long one, and contains an unbroken identifier, at phone and desktop width in light and dark.
// portal#3114: CI once lost this page's context mid-mount, with nothing from Vite in the log. A test server needs no
// file watching (the source of the reloads Vite sends without logging one) and no other step's optimizer cache; a
// reload that still happens is named by the guard, never retried.
const server = await createServer({ cacheDir: 'node_modules/.vite-install-grant-report-layout', server: { host: '127.0.0.1', port: 0, watch: null } });
const reloads = watchViteReloads(server);
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
    const where = `${width}px ${theme}`;
    const reloadMark = reloads.mark();
    try {
      const open = async (scenario) => {
        const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: theme });
        await page.route('**/__report_fixture', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html class="${theme === 'dark' ? 'dark' : ''}"><title>Grant report</title><body><main id="app"></main></body></html>` }));
        await page.goto(new URL('/__report_fixture', origin).href);
        await page.addStyleTag({ content: css });
        await page.evaluate(async (s) => { const { mountReport } = await import('/src/lib/test/fixtures/install-grant-report-harness.ts'); mountReport(document.querySelector('#app'), s); }, scenario);
        return page;
      };
      const noPageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      // The scroller the table owns: the nearest ancestor of a row that can scroll.
      const innerScroll = (page, text) => page.evaluate((needle) => {
        const el = [...document.querySelectorAll('td, p')].find((n) => n.textContent.includes(needle));
        for (let n = el; n && n !== document.body; n = n.parentElement) {
          const o = getComputedStyle(n).overflowY;
          if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 1) return { scrolls: true, tag: n.tagName };
        }
        return { scrolls: false };
      }, text);

      // Nothing inside the report may reach past the report's own edge: an unbroken identifier is wrapped, not scrolled sideways.
      const contained = (page) => page.evaluate(() => {
        const section = document.querySelector('section');
        const edge = section.getBoundingClientRect().right + 1;
        const wide = [...section.querySelectorAll('p, td, a')].filter((n) => n.getBoundingClientRect().right > edge || n.scrollWidth > n.clientWidth + 1);
        const scroller = [...section.querySelectorAll('*')].find((n) => getComputedStyle(n).overflowX === 'auto' && n.scrollWidth > n.clientWidth + 1);
        return { ok: wide.length === 0 && !scroller };
      });
      const short = await open('short');
      for (const text of ['request-1', 'grant-1', 'request-2', 'grant-2', 'request-3', 'request-4', 'request-5', 'request-6', 'NOT_ALLOWED', 'NO_ACTION', 'TERMS_INVALID', 'REQUEST_UNREADABLE']) assert.ok(await short.getByText(text, { exact: false }).count() >= 1, `${where}: ${text}`);
      await short.getByText('Written — pending signature', { exact: true }).waitFor({ state: 'visible' });
      await short.getByText('Already pending signature', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await short.getByRole('link', { name: 'View grants' }).getAttribute('href'), '/app/apps/app-1/grants');
      assert.equal((await innerScroll(short, 'request-6')).scrolls, false, `${where}: six rows must not scroll inside the report`);
      assert.equal(await noPageOverflow(short), true, `${where}: page overflow (short)`);
      const match = short.getByText('Request node: request-3', { exact: true });
      const other = short.getByText('Request node: request-4', { exact: true });
      await match.waitFor({ state: 'visible' });
      await other.waitFor({ state: 'visible' });
      await short.getByTestId('table-header-toggle').click();
      await short.getByRole('textbox', { name: 'Search grant requests' }).fill('The grant writer did not allow it');
      await match.waitFor({ state: 'visible' });
      await other.waitFor({ state: 'hidden' });
      await short.close();

      // #2987: a reason code that fits stays whole (never breaks inside a word); one wider than the row stays inside the report.
      const EXPECTED = ['(ACTION_NOT_REGISTERED)', '(REQUEST_UNREADABLE)', '(VALUES_INVALID)', '(A_RATHER_LONG_FUTURE_REASON_CODE_NAME)', '(THIS_IS_AN_ABSURDLY_LONG_REASON_CODE_THAT_CANNOT_POSSIBLY_FIT_ON_A_PHONE_ROW_AT_ALL)'];
      const OVERWIDE = EXPECTED[4];
      const codes = await open('codes');
      const measured = await codes.evaluate(() => [...document.querySelectorAll('section span.font-mono')].map((span) => {
        // The code may be several text nodes; read every character in order, with the line (top) each one sits on.
        const chars = [];
        const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (let i = 0; i < node.length; i++) {
            const range = document.createRange();
            range.setStart(node, i); range.setEnd(node, i + 1);
            chars.push({ ch: node.data[i], top: range.getBoundingClientRect().top });
          }
        }
        const text = chars.map((c) => c.ch).join('');
        const midWord = chars.flatMap((c, i) => (i > 0 && c.top > chars[i - 1].top + 1 && chars[i - 1].ch !== '_' ? [i] : []));
        // The line the label ends on: the first character of the paragraph that follows nothing of the code.
        const para = span.closest('p');
        const label = document.createRange();
        label.setStart(para, 0); label.setEnd(span, 0);
        const labelRects = [...label.getClientRects()];
        const labelBottom = Math.max(...labelRects.map((r) => r.bottom));
        return { text, midWord, onOwnLine: chars[0].top >= labelBottom - 1 };
      }));
      assert.deepEqual(measured.map((m) => m.text), EXPECTED, `${where}: the reason codes shown`);
      for (const m of measured.filter((m) => m.text !== OVERWIDE)) assert.deepEqual(m.midWord, [], `${where}: ${m.text} broke inside a word`);
      if (width === 390) {
        // Not vacuous: at phone width the long label leaves no room beside it, so a code does move to its own line.
        assert.ok(measured.some((m) => m.text === '(ACTION_NOT_REGISTERED)' && m.onOwnLine), `${where}: the code is expected to need its own line here`);
        assert.ok(measured.find((m) => m.text === OVERWIDE).midWord.length > 0, `${where}: the over-wide code is expected to need the overflow-wrap fallback`);
      }
      assert.equal(await noPageOverflow(codes), true, `${where}: page overflow (reason codes)`);
      assert.equal((await contained(codes)).ok, true, `${where}: a reason code, even an over-wide one, must stay inside the report`);
      await codes.close();

      const long = await open('long');
      assert.equal(await noPageOverflow(long), true, `${where}: page overflow (long, unbroken identifier)`);
      assert.equal((await contained(long)).ok, true, `${where}: an unbroken request id and grant id must each stay inside the report`);
      assert.ok(await long.getByText('grant-yyyy', { exact: false }).count() >= 1, `${where}: the long grant id is on the first page`);
      assert.equal(await long.getByText('long-s8', { exact: false }).count(), 0, `${where}: the long report is paged, not dumped`);
      const next = long.getByRole('button', { name: /next/i });
      assert.ok(await next.count() >= 1, `${where}: a long report keeps pagination`);
      await next.first().click();
      assert.ok(await long.getByText('long-s8', { exact: false }).count() >= 1, `${where}: the last row is reachable through pagination`);
      assert.equal(await noPageOverflow(long), true, `${where}: page overflow after paging`);
      await long.getByTestId('table-header-toggle').click();
      await long.getByRole('textbox', { name: 'Search grant requests' }).fill('long-w1');
      await long.getByText('Request node: long-w1', { exact: true }).waitFor({ state: 'visible' });
      await long.getByText('Request node: long-s8', { exact: true }).waitFor({ state: 'hidden' });
      await long.close();
      // A leg that measured clean across a reload is refused too.
      const reloaded = reloads.explain(reloadMark, where);
      if (reloaded) throw reloaded;
    } catch (e) {
      // With a reload under the leg, the failure is its symptom: throw the named cause.
      throw reloads.explain(reloadMark, where, e);
    }
  }
  console.log('Grant report layout passes at 390px and 1280px, light and dark');
} finally { try { await browser?.close(); } finally { await server.close(); } }
