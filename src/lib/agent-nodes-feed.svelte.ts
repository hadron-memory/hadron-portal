import type { MemoryNode } from '$lib/types';

/**
 * portal#3064: one lazy read of an Agent's nodes through /api/agent-nodes, owned by the page so the answer outlives the
 * tab (leaving and returning to the Nodes tab does not read again). `load()` is idempotent; `more()` asks for the next
 * page. A failed first read is `error` and keeps no rows: never an empty list that looks like an empty memory. A failed
 * `more()` keeps what is already shown and says so.
 */
export type FeedStatus = 'idle' | 'loading' | 'ready' | 'error';

export class AgentNodesFeed {
  status = $state<FeedStatus>('idle');
  nodes = $state.raw<MemoryNode[]>([]);
  /** The exact total, when the server gave one on the first page. */
  total = $state<number | null>(null);
  cursor = $state<string | null>(null);
  loadingMore = $state(false);
  moreFailed = $state(false);

  constructor(
    private readonly agentRef: string,
    private readonly scope: 'nodes' | 'system',
  ) {}

  private url(cursor: string | null): string {
    const q = new URLSearchParams({ agent: this.agentRef, scope: this.scope });
    if (cursor) q.set('cursor', cursor);
    return `/api/agent-nodes?${q}`;
  }

  private async page(cursor: string | null): Promise<{ nodes: MemoryNode[]; nextCursor: string | null; total?: number | null }> {
    const res = await fetch(this.url(cursor), { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`agent-nodes ${res.status}`);
    const body = (await res.json()) as { nodes?: unknown; nextCursor?: unknown; total?: unknown };
    if (!Array.isArray(body.nodes)) throw new Error('agent-nodes answered no node list');
    return {
      nodes: body.nodes as MemoryNode[],
      nextCursor: typeof body.nextCursor === 'string' ? body.nextCursor : null,
      total: typeof body.total === 'number' ? body.total : null,
    };
  }

  async load(): Promise<void> {
    if (this.status !== 'idle') return;
    this.status = 'loading';
    try {
      const p = await this.page(null);
      this.nodes = p.nodes;
      this.cursor = p.nextCursor;
      this.total = p.total ?? null;
      this.status = 'ready';
    } catch {
      this.status = 'error';
    }
  }

  /** After a failed first read: ask again. Anything else is not a retry, so it does nothing. */
  async retry(): Promise<void> {
    if (this.status !== 'error') return;
    this.status = 'idle';
    await this.load();
  }

  async more(): Promise<void> {
    if (this.status !== 'ready' || this.cursor === null || this.loadingMore) return;
    this.loadingMore = true;
    this.moreFailed = false;
    try {
      const p = await this.page(this.cursor);
      const seen = new Set(this.nodes.map((n) => n.id));
      this.nodes = [...this.nodes, ...p.nodes.filter((n) => !seen.has(n.id))];
      this.cursor = p.nextCursor;
    } catch {
      this.moreFailed = true;
    } finally {
      this.loadingMore = false;
    }
  }
}
