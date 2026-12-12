// portal#3114: failure controls for the install grant report layout check, loaded from outside with
// `node --import`, so the script under test carries no test hook. `REPORT_CONTROL` picks one:
// `vite-reload` sends a real Vite full reload while the first leg is evaluating in its page;
// `page-overflow` widens the page under the first leg, a genuine layout break.
import { register } from 'node:module';
import { chromium } from 'playwright';

// The script's `createServer` is wrapped so the control can reach the server it starts.
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    const found = await next(specifier, context);
    if (specifier !== 'vite' || !context.parentURL?.endsWith('/test-install-grant-report-layout.mjs')) return found;
    const real = JSON.stringify(found.url);
    const source = 'import * as vite from ' + real + '; export * from ' + real + ';' +
      'export async function createServer(...args) { return (globalThis.controlledViteServer = await vite.createServer(...args)); }';
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  }
`)}`);

const control = process.env.REPORT_CONTROL;
let fired = false;
const launch = chromium.launch;
chromium.launch = async function (...args) {
  const browser = await launch.apply(this, args);
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...options) => {
    const page = await newPage(...options);
    const connected = new Promise((resolve) => page.on('console', (m) => { if (m.text().includes('[vite] connected')) resolve(); }));
    const evaluate = page.evaluate.bind(page);
    page.evaluate = async (fn, arg) => {
      const result = await evaluate(fn, arg);
      if (fired || !String(fn).includes('mountReport')) return result;
      fired = true;
      console.log(`CONTROL ACTIVE: ${control}`);
      if (control === 'page-overflow') await page.addStyleTag({ content: 'body { min-width: 3000px }' });
      if (control === 'vite-reload') {
        await connected;
        const pending = evaluate(() => new Promise(() => {}));
        globalThis.controlledViteServer.environments.client.hot.send({ type: 'full-reload', path: '*' });
        await pending;
      }
      return result;
    };
    return page;
  };
  return browser;
};
