/**
 * portal#3064 slice 2: the `data` of an opened conversation and the `content` of an opened partial, read one node at a
 * time through /api/agent-nodes?scope=node when its sub-tab opens (the list itself carries no body field). Owned by the
 * page, one per agent scope, so reopening a sub-tab does not read again and a late answer for another agent lands in a
 * discarded instance. A failed read is `error`, never an empty body that looks like an empty node.
 */
export type BodyStatus = 'loading' | 'ready' | 'error';
export type BodyEntry = { status: BodyStatus; data: unknown; content: string | null };

export class SystemNodeBodies {
  entries = $state.raw<Record<string, BodyEntry>>({});

  constructor(private readonly agentRef: string) {}

  private set(loc: string, e: BodyEntry) {
    this.entries = { ...this.entries, [loc]: e };
  }

  get(loc: string): BodyEntry | undefined {
    return this.entries[loc];
  }

  /** Idempotent: a loc already loading or read is left alone. A failed one is read again only through `retry`. */
  async load(loc: string): Promise<void> {
    if (this.entries[loc]) return;
    this.set(loc, { status: 'loading', data: null, content: null });
    try {
      const q = new URLSearchParams({ agent: this.agentRef, scope: 'node', loc });
      const res = await fetch(`/api/agent-nodes?${q}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`agent-nodes ${res.status}`);
      const body = (await res.json()) as { node?: { data?: unknown; content?: unknown } };
      if (!body.node || typeof body.node !== 'object') throw new Error('agent-nodes answered no node');
      this.set(loc, { status: 'ready', data: body.node.data ?? null, content: typeof body.node.content === 'string' ? body.node.content : null });
    } catch {
      this.set(loc, { status: 'error', data: null, content: null });
    }
  }

  async retry(loc: string): Promise<void> {
    if (this.entries[loc]?.status !== 'error') return;
    const { [loc]: _gone, ...rest } = this.entries;
    this.entries = rest;
    await this.load(loc);
  }
}
