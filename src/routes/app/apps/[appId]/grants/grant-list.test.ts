import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseGrantList,
  readGrantList,
  GRANT_READ_TIMEOUT_MS,
} from "./grant-list";
import { grantsFixture } from "./grants.fixture";
const scope = {
  appId: "app-example",
  viewerId: "person-example",
  routeRef: "hrn:app:example.test:team",
  offset: 0,
  organizationId: null,
};
const body = () => {
  const d = grantsFixture();
  return {
    appId: scope.appId,
    viewerId: scope.viewerId,
    offset: 0,
    actionDefinitions: d.actionDefinitions,
    actionDefinitionsFailed: false,
    grants: d.grants,
    holders: d.holders,
    nodes: { "node-example": null },
  };
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it('rejects an old or malformed payload instead of silently replacing missing metadata with []', () => {
  const payload = body() as any;
  delete payload.actionDefinitions;
  expect(parseGrantList(payload, scope)).toBeNull();
});
describe("a malformed row refuses the payload (#2737 item 2)", () => {
  it.each([
    ["null", null],
    ["a number", 42],
    ["a string", "junk"],
    ["an array", []],
  ])("answers null for %s as a grants.items row, never throws", (_k, row) => {
    const b = body() as any;
    b.grants.items = [b.grants.items[0], row];
    expect(() => parseGrantList(b, scope)).not.toThrow();
    expect(parseGrantList(b, scope)).toBeNull();
  });
});
describe("owned Grants read", () => {
  it("accepts legal count lag and uses no-store JSON at the exact route scope", async () => {
    const payload = body();
    payload.grants.total = 0;
    const fetcher = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal("fetch", fetcher);
    expect((await readGrantList(scope))?.grants.items).toHaveLength(1);
    expect(fetcher.mock.calls[0][0]).toBe(
      "/app/apps/hrn%3Aapp%3Aexample.test%3Ateam/grants/list?offset=0",
    );
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      cache: "no-store",
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
  });
  it.each([
    "viewer",
    "app",
    "offset",
    "grant-app",
    "missing-stamp",
    "allows",
    "holder",
    "node",
    "duplicate",
    "too-many",
  ])("refuses a malformed or foreign %s payload", (kind) => {
    const b: any = body();
    if (kind === "viewer") b.viewerId = "other";
    if (kind === "app") b.appId = "other";
    if (kind === "offset") b.offset = 20;
    if (kind === "grant-app")
      b.grants.items = [{ ...b.grants.items[0], appId: "other" }];
    if (kind === "missing-stamp") {
      b.grants.items = [{ ...b.grants.items[0] }];
      delete b.grants.items[0].revokedAt;
    }
    if (kind === "allows")
      b.grants.items = [{ ...b.grants.items[0], allows: "false" }];
    if (kind === "holder") b.holders = {};
    if (kind === "node") b.nodes = { "node-example": { name: "missing id" } };
    if (kind === "duplicate")
      b.grants.items = [b.grants.items[0], b.grants.items[0]];
    if (kind === "too-many")
      b.grants.items = Array.from({ length: 21 }, () => b.grants.items[0]);
    expect(parseGrantList(b, scope)).toBeNull();
  });
  it.each([
    ["omitted", undefined],
    ["a string", "false"],
  ])("refuses a payload whose actionDefinitionsFailed is %s", (_k, value) => {
    const b: any = body();
    if (value === undefined) delete b.actionDefinitionsFailed;
    else b.actionDefinitionsFailed = value;
    expect(parseGrantList(b, scope)).toBeNull();
  });
  // #2688: the refresh payload carries the memories a memory.read grant names,
  // resolved like node refs. Form (a) names the organization and needs none.
  const memory = { id: "mem-a", name: "Design notes", urn: "hrn:mem:example.test:design" };
  const readRow = (values: unknown) => ({
    ...grantsFixture().grants.items[0],
    id: "grant-read",
    holderKind: "APP",
    holderId: "app-example",
    action: "memory.read",
    values,
  });
  const appHolder = { id: "app-example", name: "Documentation team", urn: "hrn:app:example.test:team" };
  const readBody = (values: unknown, nodes: unknown) => {
    const b: any = body();
    b.grants = { items: [readRow(values)], total: 1 };
    b.holders = { "APP:app-example": appHolder };
    b.nodes = nodes;
    return b;
  };
  it("carries the named memories of a form (b) grant into the view", () => {
    const parsed = parseGrantList(
      readBody({ memory: ["mem-a", "mem-b"] }, { "mem-a": memory, "mem-b": null }),
      { ...scope, organizationId: "org-example" },
    );
    expect(parsed?.nodes).toEqual({ "mem-a": memory, "mem-b": null });
  });
  it("requires one resolved entry per named memory, null for unreadable", () => {
    expect(
      parseGrantList(readBody({ memory: ["mem-a"] }, {}), {
        ...scope,
        organizationId: "org-example",
      }),
    ).toBeNull();
    expect(
      parseGrantList(readBody({ memory: "mem-a" }, { "mem-a": null }), {
        ...scope,
        organizationId: null,
      }),
    ).not.toBeNull();
  });
  it("asks no node read for the organization form", () => {
    expect(
      parseGrantList(readBody({ memory: "org-example" }, {}), {
        ...scope,
        organizationId: "org-example",
      }),
    ).not.toBeNull();
  });
  it("answers a beyond-cap memory with itself instead of refusing the payload", () => {
    // The server's plan stops at READ_SUBJECT_REF_CAP subject reads per page,
    // so ids past the cap never appear in `nodes`. The parse computes the same
    // plan over the same rows: the payload stays accepted and the skipped id
    // answers with itself — the row shows the id it knows, distinct from the
    // stronger "Memory unavailable" an unreadable memory renders.
    const ids = Array.from({ length: 21 }, (_, i) => `m${i}`);
    const nodes = Object.fromEntries(
      ids.slice(0, 20).map((id) => [id, { ...memory, id }]),
    );
    const parsed = parseGrantList(
      readBody({ memory: ids }, nodes),
      { ...scope, organizationId: "org-example" },
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.nodes).toMatchObject(nodes);
    expect(parsed?.nodes.m20).toEqual({ id: "m20", name: "m20" });
  });
  it.each(["HTTP", "JSON", "rejection"])(
    "contains a %s failure without throwing",
    async (kind) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          kind === "rejection"
            ? () => Promise.reject(Error("private"))
            : async () => ({
                ok: kind !== "HTTP",
                json: async () => {
                  throw Error("malformed");
                },
              }),
        ),
      );
      expect(await readGrantList(scope)).toBeNull();
    },
  );
  it.each(["fetch", "JSON"])(
    "bounds a hung %s stage and aborts it",
    async (stage) => {
      vi.useFakeTimers();
      let signal: AbortSignal;
      vi.stubGlobal(
        "fetch",
        vi.fn((_u, opts) => {
          signal = opts.signal;
          return stage === "fetch"
            ? new Promise(() => {})
            : Promise.resolve({ ok: true, json: () => new Promise(() => {}) });
        }),
      );
      const read = readGrantList(scope);
      await vi.advanceTimersByTimeAsync(GRANT_READ_TIMEOUT_MS);
      expect(await read).toBeNull();
      expect(signal!.aborted).toBe(true);
    },
  );
  it("honours external cancellation even when fetch resolves late", async () => {
    const controller = new AbortController();
    let resolve!: (v: unknown) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((r) => (resolve = r))),
    );
    const read = readGrantList(scope, controller.signal);
    controller.abort();
    expect(await read).toBeNull();
    resolve({ ok: true, json: async () => body() });
  });
  it("accepts only typed actor references belonging to the served grants", () => {
    const b: any = body();
    b.grants.items = [{ ...b.grants.items[0], issuerUserId: "signer" }];
    b.actors = {
      "USER:signer": { id: "signer", name: "Signer", urn: "hrn:user:signer" },
    };
    expect(parseGrantList(b, scope)?.actors?.["USER:signer"].name).toBe(
      "Signer",
    );
    b.actors["USER:other"] = { id: "other", name: "Foreign actor" };
    expect(parseGrantList(b, scope)).toBeNull();
    delete b.actors["USER:other"];
    b.grants.items[0].verifiedBy = 42;
    expect(parseGrantList(b, scope)).toBeNull();
  });
});

it('accepts an omitted agent requester and preserves a valid agent requester', () => {
  const absent = body();
  expect(parseGrantList(absent, scope)).not.toBeNull();
  const withAgent = body();
  withAgent.grants.items = withAgent.grants.items.map(g => ({ ...g, requestedByAgentId: 'agent-1' }));
  expect(parseGrantList(withAgent, scope)?.grants.items[0].requestedByAgentId).toBe('agent-1');
});
