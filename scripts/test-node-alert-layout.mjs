// #2959: the node page's unknown-outcome alert (a duplicate or convert POST that got no answer) must not paint over
// the Actions button, or a mouse user cannot retry without a reload. Real Chromium, the route's own header classes,
// the real NodeActionsMenu and Vite's compiled stylesheet. A focused fixture; QA still drives the authenticated page.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:node-alert-layout
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'svelte/compiler';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const source = readFileSync('src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte', 'utf8');

// Walk the route's markup, remembering each element's ancestors so the fixture can rebuild the alert's real nesting.
const found = [];
(function walk(value, ancestors) {
  if (!value || typeof value !== 'object') return;
  let next = ancestors;
  if (value.type === 'RegularElement') {
    found.push({ el: value, ancestors });
    next = [...ancestors, value];
  }
  for (const child of Object.values(value)) {
    if (Array.isArray(child)) child.forEach((c) => walk(c, next));
    else walk(child, next);
  }
})(parse(source, { modern: true }).fragment, []);

const attr = (el, name) => el.attributes.find((a) => a.name === name);
// Class attribute values may carry `{...}` expressions; keep their static text.
const classes = (el) => {
  const value = attr(el, 'class')?.value;
  return Array.isArray(value) ? value.filter((part) => part.type === 'Text').map((part) => part.data).join(' ') : '';
};

const alertHit = found.find(({ el }) =>
  attr(el, 'role')?.value?.[0]?.data === 'alert' &&
  source.slice(el.start, el.end).includes('duplicateActionError ?? convertToTaskActionError'));
assert.ok(alertHit, 'the duplicate/convert unknown-outcome alert is no longer in the node page: update this check');
const alertEl = alertHit.el;
const wrapperEl = alertHit.ancestors.at(-1); // the element the alert is positioned against
const groupEl = alertHit.ancestors.at(-2); // the header's actions group, which holds the menu
assert.ok(wrapperEl && groupEl, 'the alert has no wrapper and actions group to rebuild');
assert.ok(
  source.slice(groupEl.start, groupEl.end).includes('<NodeActionsMenu'),
  'the alert no longer sits beside the Actions menu in one group: update this check',
);

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const response = await fetch(new URL('src/app.css?direct', origin));
  assert.equal(response.status, 200);
  const css = await response.text();
  const { default: NodeActionsMenu } = await server.ssrLoadModule('/src/lib/components/NodeActionsMenu.svelte');
  const { render } = await server.ssrLoadModule('svelte/server');
  const menu = render(NodeActionsMenu, { props: {
    actions: [{ id: 'duplicate', label: 'Duplicate' }, { id: 'convert-to-task', label: 'Convert to task' }],
    label: 'Actions for Node',
  } }).body;

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const measure = () => page.evaluate(() => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
    const trigger = rect(document.querySelector('[aria-label="Actions for Node"]'));
    const alert = rect(document.querySelector('[role="alert"]'));
    return {
      trigger, alert,
      overlaps: trigger.left < alert.right && alert.left < trigger.right && trigger.top < alert.bottom && alert.top < trigger.bottom,
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // The header row: title at the left, the actions group at the right edge, as on the route.
    await page.setContent(`<style>${css}</style>
      <main style="width:${width - 32}px;margin:40px 16px">
        <div class="flex items-start justify-between gap-3">
          <h1 class="min-w-0 text-xl font-semibold">Node</h1>
          <div class="${classes(groupEl)}">
            ${menu}
            <div class="${classes(wrapperEl)}">
              <div role="alert" class="${classes(alertEl)}">The copy was not confirmed. Check this memory’s nodes before trying again.</div>
            </div>
          </div>
        </div>
        <p>Content below the header.</p>
      </main>`);
    const fixed = await measure();
    assert.equal(fixed.overlaps, false, `the alert covers the Actions button at ${width}px: ${JSON.stringify(fixed)}`);
    assert.ok(fixed.alert.left >= 0 && fixed.alert.right <= fixed.width, `the alert leaves the viewport at ${width}px: ${JSON.stringify(fixed)}`);
    assert.equal(fixed.scrollWidth, width, `the alert widens the page at ${width}px`);

    // Prove the browser sees the defect: pull the alert up to the row's top and it must cover the button.
    await page.evaluate(() => {
      const alert = document.querySelector('[role="alert"]');
      alert.style.top = '0';
      alert.style.marginTop = '0';
    });
    assert.equal((await measure()).overlaps, true, `the overlap mutant must cover the Actions button at ${width}px`);
  }
  console.log('node alert layout: ok');
} finally {
  await browser?.close();
  await server.close();
}
