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
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.route('**/__report_fixture', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Grant report</title><main id="app"></main>' }));
    await page.goto(new URL('/__report_fixture', origin).href);
    await page.addStyleTag({ content: css });
    await page.evaluate(async () => { const { mountReport } = await import('/src/lib/test/fixtures/install-grant-report-harness.ts'); mountReport(document.querySelector('#app')); });
    for (const text of ['request-1', 'grant-1', 'request-2', 'grant-2', 'request-3', 'NOT_ALLOWED']) assert.equal(await page.getByText(text, { exact: false }).count(), 1, `${width}: ${text}`);
    assert.equal(await page.getByRole('link', { name: 'View grants' }).getAttribute('href'), '/app/apps/app-1/grants');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}: page overflow`);
    await page.close();
  }
  console.log('Grant report layout passes at 390px and 1280px');
} finally { try { await browser?.close(); } finally { await server.close(); } }
