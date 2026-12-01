// portal#1700: the restored Nodes tab on bounded reads, in real Chromium with the compiled app.css.
// The two doors are answered from a deterministic 30k-shaped fixture (3,000 top-level nodes, each
// with 9 children, plus a node-less branch that only the Table reaches). What it pins that jsdom
// cannot: one request per user action, a mounted-row count that stays bounded as pages accumulate,
// no horizontal overflow at 390px, and no memoryNodes/memoryEdges/graph read, light and dark.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:nodes-tab-lazy
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const MEM = 'mem-30k';
// portal#2838: a declared collection, so the Table offers an object type and property columns.
const SCHEMA = { objectTypes: { competitor: { fields: { stage: { type: 'text' }, headquarters: { type: 'text' } } } } };
const RELOADED = /Execution context was destroyed|navigation/i;
const TOP = 3000;
const KIDS = 9;
const node = (loc, i) => ({ id: `id:${loc}`, loc, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM, memory: { id: MEM, urn: 'hrn:mem:fixture.test:m', name: 'M' } });
const TABLE_TOTAL = TOP * (KIDS + 1);
const topLoc = (i) => `t${String(i).padStart(5, '0')}`;
// Table order: every top node then its kids; 30,000 rows in all, the last one a node-less `ghost:` row (inside the declared count, so a drain reaches it).
const tableRow = (n) => (n < TABLE_TOTAL - 1 ? (n % (KIDS + 1) === 0 ? node(topLoc(n / (KIDS + 1)), n) : node(`${topLoc(Math.floor(n / (KIDS + 1)))}:k${n % (KIDS + 1)}`, n)) : node(`ghost:deep:g${n}`, n));


// portal#2871: what the object type narrows to, told apart from the plain list by id and name. More
// than one table page, so "the rows on screen" and "the rows loaded" differ.
const COMPETITORS = 60;
const competitorRow = (i) => ({ ...node(`c${i}`, i), name: `Competitor ${i}` });

function page(rows, size, offset, count) {
  const slice = [];
  for (let i = offset; i < Math.min(count, offset + size + 1); i++) slice.push(rows(i));
  return { rows: slice.slice(0, size), hasMore: slice.length > size };
}

// portal#2685: the tree door pages by the server's segment cursor (here "c<n>" = n segments served so far)
// and reports how many childrenOf rows it consumed. Top-level row 1 is a node-less branch (hasNode false).
function treePage(rows, count, cursor) {
  const start = cursor === null ? 0 : Number(cursor.slice(1));
  const slice = [];
  for (let i = start; i < Math.min(count, start + 20); i++) slice.push(rows(i));
  const end = start + slice.length;
  return { rows: slice, hasMore: end < count, endCursor: end < count ? `c${end}` : null, nodeConsumed: slice.filter((r) => r.hasNode).length };
}

async function answer(route, requests) {
  const url = new URL(route.request().url());
  requests.push(url.pathname.replace(/^.*\/nodes\//, '') + url.search);
  const offset = Number(url.searchParams.get('offset') ?? 0);
  let body;
  if (url.pathname.endsWith('/nodes/page') && url.searchParams.get('objectType') === 'competitor') body = page(competitorRow, 50, offset, COMPETITORS);
  else if (url.pathname.endsWith('/nodes/page')) body = page(tableRow, 50, offset, TABLE_TOTAL);
  else {
    const parent = url.searchParams.get('parent') ?? '';
    const after = url.searchParams.get('after');
    body = parent === ''
      ? treePage((i) => (i === 1 ? { ...node(topLoc(i), i), id: `segment:${MEM}:${topLoc(i)}`, hasNode: false } : { ...node(topLoc(i), i), hasNode: true }), TOP, after)
      : treePage((i) => ({ ...node(`${parent}:k${i + 1}`, i), hasNode: true }), KIDS, after);
  }
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
}

async function mountOnce(page, origin, css, pane) {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.route('**/__blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>nodes</title>' }));
      await page.goto(new URL('/__blank', origin).href);
      await page.evaluate(([css, pane]) => {
        document.head.innerHTML = '';
        try { localStorage.setItem('hadron:memoryBrowser:nodesPane', pane); } catch {}
        document.body.innerHTML = `<style>${css}</style><main id="col" style="max-width:960px;margin:0 auto;padding:0 16px"></main>`;
      }, [css, pane]);
      await page.evaluate(async ([mem, schema]) => {
        const { mountLazyNodes } = await import('/src/lib/test/fixtures/lazy-nodes-harness.ts');
        mountLazyNodes(document.getElementById('col'), mem, schema);
      }, [MEM, SCHEMA]);
      return;
    } catch (e) {
      if (attempt >= 5 || !RELOADED.test(String(e))) throw e;
    }
  }
}

// portal#2763 item 2: real typing. A tag the box does not take stays typed, its reason shows under the
// row, and the reader fixes it in place. A pasted tab is the reachable refusal (maxlength stops length).
async function tagBoxKeepsDraft(p, label) {
  const input = p.locator('[data-testid="nodes-tag-input"]');
  const chips = p.locator('[data-testid="nodes-tag-chip"]');
  const reasonUnderBox = async (testid) => {
    const box = await input.boundingBox();
    const gap = (await p.locator(`[data-testid="${testid}"]`).boundingBox()).y - (box.y + box.height);
    assert.ok(gap >= 0 && gap <= 16, `${label} tag box: the reason is right under the box (${gap}px)`);
  };
  await input.fill('bad\ttag');
  await input.press('Enter');
  assert.equal(await input.inputValue(), 'bad\ttag', `${label} tag box: a refused tag stays typed`);
  const refused = p.locator('[data-testid="nodes-tag-refused"]');
  assert.match(await refused.innerText(), /tab or other control character/, `${label} tag box: the reason shows`);
  await reasonUnderBox('nodes-tag-refused');
  await input.fill('alpha');
  await input.press('Enter');
  await chips.first().waitFor();
  assert.equal(await input.inputValue(), '', `${label} tag box: an accepted tag empties the box`);
  await input.pressSequentially('alpha');
  await input.press('Enter');
  assert.equal(await input.inputValue(), 'alpha', `${label} tag box: a duplicate stays typed`);
  assert.match(await p.locator('[data-testid="nodes-tag-duplicate"]').innerText(), /already applied/, `${label} tag box: the duplicate is said`);
  await input.press('End');
  await input.pressSequentially('-2');
  await input.press('Enter');
  assert.equal(await chips.count(), 2, `${label} tag box: the draft fixed in place is added`);
  // With chips enough to wrap, the reason still sits between the box and the chips.
  for (let i = 0; i < 12; i++) { await input.fill(`project-tag-${i}`); await input.press('Enter'); }
  await input.fill('alpha');
  await input.press('Enter');
  await reasonUnderBox('nodes-tag-duplicate');
  // portal#2820: at the 20-tag limit a new tag says why it is not added, in the same place.
  for (let i = 12; i < 18; i++) { await input.fill(`project-tag-${i}`); await input.press('Enter'); }
  assert.equal(await chips.count(), 20, `${label} tag box: twenty tags applied`);
  await input.fill('one-too-many');
  await input.press('Enter');
  assert.equal(await input.inputValue(), 'one-too-many', `${label} tag box: a tag past the limit stays typed`);
  assert.match(await p.locator('[data-testid="nodes-tag-over-limit"]').innerText(), /at most 20 tags/, `${label} tag box: the limit reason shows`);
  assert.equal(await input.getAttribute('aria-invalid'), 'true', `${label} tag box: the limit marks the box invalid`);
  await reasonUnderBox('nodes-tag-over-limit');
  if (process.env.NODES_TAB_SHOTS) await p.screenshot({ path: `${process.env.NODES_TAB_SHOTS}/tag-limit-${label.replace(/ /g, '-')}.png` });
}

// portal#2838: property columns in the real layout. The object type narrows the rows shown. Nothing reads
// properties until a column is on; then one read for the rows on screen, the values land in their column, a missing one stays blank, and a
// long value does not push the page wide at 390px.
async function propertyColumns(p, label, requests, propertyReads, pageSize) {
  assert.equal(propertyReads.length, 0, `${label} properties: nothing read before a column is on`);
  await p.selectOption('[data-testid="nodes-object-type"]', 'competitor');
  await p.waitForSelector('tbody tr:has-text("Competitor 0")');
  assert.ok(requests.includes('page?offset=0&objectType=competitor'), `${label} properties: the type is asked of the server (${requests.join(', ')})`);
  const shown = (await p.locator('tbody tr').allInnerTexts()).map((text) => /Competitor (\d+)/.exec(text)?.[1]);
  const firstPage = Array.from({ length: pageSize }, (_, i) => String(i));
  assert.deepEqual(shown, firstPage, `${label} properties: the rows shown are the narrowed list's first page (${shown})`);
  await p.click('[data-testid="nodes-property-columns"] summary');
  await p.check('[data-testid="nodes-property-column"][value="stage"]');
  await p.waitForSelector('td[data-property-column="stage"]:has-text("series-b")');
  assert.equal(propertyReads.length, 1, `${label} properties: one read for the rows on screen (${propertyReads.length})`);
  assert.deepEqual(propertyReads[0], firstPage.map((i) => `id:c${i}`), `${label} properties: only the displayed page is read (${propertyReads[0].length})`);
  await p.fill('[data-testid="nodes-property-add-input"]', 'notes');
  await p.click('[data-testid="nodes-property-add"]');
  await p.waitForSelector('th:has-text("notes")');
  const blank = await p.locator('tbody tr').nth(1).locator('td[data-property-column="stage"]').innerText();
  assert.equal(blank.trim(), '', `${label} properties: a missing value is blank`);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${label} properties: horizontal overflow ${overflow}px`);
  if (process.env.NODES_TAB_SHOTS) await p.screenshot({ path: `${process.env.NODES_TAB_SHOTS}/property-columns-${label.replace(/ /g, '-')}.png` });
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  const { DEFAULT_PAGE_SIZE } = await server.ssrLoadModule('/src/lib/node-list-page-size.ts');
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      const label = `${width}px ${scheme}`;
      for (const pane of ['table', 'tree']) {
        const p = await browser.newPage({ viewport: { width, height: 844 } });
        const requests = [];
        const forbidden = [];
        p.on('request', (r) => { if (/memoryNodes|memoryEdges|\/graph|graphql/i.test(r.url()) || /memoryNodes|memoryEdges/.test(r.postData() ?? '')) forbidden.push(r.url()); });
        await p.route('**/nodes/page*', (route) => answer(route, requests));
        await p.route('**/nodes/children*', (route) => answer(route, requests));
        const propertyReads = [];
        await p.route('**/api/nodes/properties', async (route) => {
          const { refs } = JSON.parse(route.request().postData() ?? '{}');
          propertyReads.push(refs);
          // Every other row has a stage; the first also carries a long note, the cell must truncate it.
          const rows = refs.map((id, i) => ({ id, properties: i % 2 === 0 ? { stage: 'series-b', notes: i === 0 ? 'A very long free-text note that must stay inside its cell and never widen the page '.repeat(3) : null } : {} }));
          await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ rows, unavailable: [], omitted: [] }) });
        });
        await mountOnce(p, origin, css, pane);
        await p.evaluate((dark) => {
          document.documentElement.classList.toggle('dark', dark);
          document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
        }, scheme === 'dark');

        if (pane === 'table') {
          await p.waitForSelector('table tbody tr');
          assert.deepEqual(requests, ['page?offset=0'], `${label} table: first paint is exactly one bounded page (${requests})`);
          for (let i = 1; i <= 5; i++) {
            await p.click('button:has-text("Load more nodes")');
            await p.waitForFunction((n) => /\b(\d+) loaded/.test(document.body.innerText) && Number(/(\d+) loaded/.exec(document.body.innerText)[1]) >= n, 50 * (i + 1));
          }
          assert.deepEqual(requests, ['page?offset=0', 'page?offset=50', 'page?offset=100', 'page?offset=150', 'page?offset=200', 'page?offset=250'], `${label} table: one read per click`);
          const rows = await p.locator('table tbody tr').count();
          assert.ok(rows <= 60, `${label} table: ${rows} mounted rows after 300 loaded (must stay a page, not the list)`);
          await tagBoxKeepsDraft(p, label);
          await p.click('[data-testid="nodes-search-clear"]');
          await p.waitForFunction(() => document.querySelectorAll('[data-testid="nodes-tag-chip"]').length === 0);
          await propertyColumns(p, label, requests, propertyReads, DEFAULT_PAGE_SIZE);
        } else {
          await p.waitForSelector('[data-testid="tree-node"]');
          assert.equal(await p.locator('[data-testid="tree-branch"]').count(), 1, `${label} tree: the node-less branch is listed and marked`);
          assert.deepEqual(requests, ['children?parent=&nodeOffset=0'], `${label} tree: first paint is exactly one top-level page (${requests})`);
          for (let i = 1; i <= 30; i++) {
            await p.evaluate(() => { const s = document.querySelector('[data-testid="tree-scroller"]'); s.scrollTop = s.scrollHeight; });
            await p.waitForSelector('button:has-text("Load more nodes")');
            await p.click('button:has-text("Load more nodes")');
            await p.waitForFunction((n) => document.querySelector('[data-testid="tree-list"]').style.height === `${n * 32}px`, 20 * (i + 1) + 1);
          }
          const mounted = await p.locator('[data-testid="tree-node"]').count();
          assert.ok(mounted < 80, `${label} tree: ${mounted} mounted rows after 620 loaded (windowed, not drained)`);
          assert.equal(requests.length, 31, `${label} tree: one request per Load more nodes (${requests.length})`);
          // A folder opens its children with one read.
          await p.evaluate(() => { document.querySelector('[data-testid="tree-scroller"]').scrollTop = 0; });
          await p.click('button[aria-label="Expand"]');
          await p.waitForSelector('a[title^="t00000:k"]');
          assert.ok(requests.at(-1).startsWith('children?parent=t00000&nodeOffset=0'), `${label} tree: folder read (${requests.at(-1)})`);
        }
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 0, `${label} ${pane}: horizontal overflow ${overflow}px`);
        assert.deepEqual(forbidden, [], `${label} ${pane}: no memoryNodes/memoryEdges/graph read`);
        await p.close();
        console.log(`ok ${label} ${pane}: ${requests.length} bounded reads, no overflow`);
      }
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
