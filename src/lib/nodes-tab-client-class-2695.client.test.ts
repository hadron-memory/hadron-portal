import { afterEach, describe, expect, it, vi } from 'vitest';
import { readTablePage, readTreePage } from './nodes-tab-client';

afterEach(() => vi.unstubAllGlobals());

// portal#2695: the two doors are asked for the view the tab shows. Knowledge is what an unqualified read already is, so
// its URL is the one it always was; Instructions adds `class=instructions`.
function stub() {
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [], hasMore: false, endCursor: null })));
  vi.stubGlobal('fetch', fetchMock);
  return () => String(fetchMock.mock.calls[0][0]);
}

describe('the Nodes tab client names its view', () => {
  it('table: Instructions adds class=instructions, Knowledge does not', async () => {
    let url = stub();
    await readTablePage('m', 0, undefined, undefined, 'instructions');
    expect(url()).toBe('/app/memories/m/nodes/page?offset=0&class=instructions');
    url = stub();
    await readTablePage('m', 0);
    expect(url()).toBe('/app/memories/m/nodes/page?offset=0');
  });

  it('tree: Instructions adds class=instructions after the cursor, Knowledge does not', async () => {
    let url = stub();
    await readTreePage('m', 'p', { after: 'c1' }, undefined, 'instructions');
    expect(url()).toBe('/app/memories/m/nodes/children?parent=p&after=c1&class=instructions');
    url = stub();
    await readTreePage('m', 'p', { after: null });
    expect(url()).toBe('/app/memories/m/nodes/children?parent=p');
  });
});
