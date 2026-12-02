import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMoreChildren } from './children-page';

afterEach(() => vi.unstubAllGlobals());

// portal#2695: "Show more" reads the next page in the view the section is showing.
describe('readMoreChildren: the view rides along', () => {
  for (const view of ['knowledge', 'instructions'] as const) {
    it(`asks for the next page in ${view}`, async () => {
      const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ children: [], hasMore: false })));
      vi.stubGlobal('fetch', fetchMock);
      await readMoreChildren('/app/memories/m', 'n1', 20, view);
      expect(fetchMock.mock.calls[0][0]).toBe(`/app/memories/m/nodes/n1/children?offset=20&class=${view}`);
    });
  }
  it('is Knowledge when no view is given', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ children: [], hasMore: false })));
    vi.stubGlobal('fetch', fetchMock);
    await readMoreChildren('/app/memories/m', 'n1', 0);
    expect(fetchMock.mock.calls[0][0]).toContain('class=knowledge');
  });
});
