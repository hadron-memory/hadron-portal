import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  const longId = 'request-' + 'x'.repeat(100);
  const six = { written: [{ requestNodeId: longId, grantId: 'grant-1' }, { requestNodeId: 'request-2', grantId: 'grant-2' }], alreadyPending: [{ requestNodeId: 'request-3', grantId: 'grant-3' }], skipped: ['NO_ACTION', 'NOT_ALLOWED', 'VALUES_INVALID'].map((reason, i) => ({ requestNodeId: `skipped-${i}`, reason })) };
  const lightBorders = new Map();
  for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: theme });
    await page.route('**/__report_fixture', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Grant report</title><main id="app"></main>' }));
    await page.goto(new URL('/__report_fixture', origin).href);
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), theme === 'dark');
    await page.addStyleTag({ content: css });
    await page.evaluate(async (report) => { const { mountReport } = await import('/src/lib/test/fixtures/install-grant-report-harness.ts'); mountReport(document.querySelector('#app'), report); }, six);
    const border = await page.locator('section').first().evaluate((el) => getComputedStyle(el).borderTopColor);
    if (theme === 'light') lightBorders.set(width, border);
    else assert.notEqual(border, lightBorders.get(width), `${width}: dark styling is active`);
    assert.equal(await page.getByText('skipped-2', { exact: false }).count(), 1, `${width}/${theme}: sixth row`);
    const container = page.locator('table').locator('..');
    const size = await container.evaluate(e => ({ height: e.clientHeight, scroll: e.scrollHeight }));
    assert.ok(size.scroll <= size.height + 1, `${width}/${theme}: report scrolls inside (${JSON.stringify(size)})`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}/${theme}: page overflow`);
    assert.equal(await page.getByRole('link', { name: 'View grants' }).getAttribute('href'), '/app/apps/app-1/grants');
    await page.getByTestId('table-header-toggle').click();
    await page.getByRole('textbox', { name: 'Search grant requests' }).fill('Request was not allowed');
    assert.equal(await page.getByText('skipped-1', { exact: false }).count(), 1, `${width}/${theme}: reason label searchable`);
    assert.equal(await page.getByText('skipped-0', { exact: false }).count(), 0, `${width}/${theme}: search narrows rows`);
    await page.goto(new URL('/__report_fixture', origin).href);
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), theme === 'dark');
    await page.addStyleTag({ content: css });
    const longer = { written: Array.from({ length: 12 }, (_, i) => ({ requestNodeId: `long-${i}`, grantId: `grant-${i}` })), alreadyPending: [], skipped: [] };
    await page.evaluate(async (report) => { const { mountReport } = await import('/src/lib/test/fixtures/install-grant-report-harness.ts'); mountReport(document.querySelector('#app'), report); }, longer);
    assert.equal(await page.getByText('long-11', { exact: false }).count(), 0, `${width}/${theme}: second page initially hidden`);
    await page.getByRole('button', { name: 'Next' }).click();
    assert.equal(await page.getByText('long-11', { exact: false }).count(), 1, `${width}/${theme}: second page reachable`);
    await page.close();
  }
  console.log('Grant report six-row and pagination layout passes light/dark at 390px and 1280px');
} finally { try { await browser?.close(); } finally { await server.close(); } }
