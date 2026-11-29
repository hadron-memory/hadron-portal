import { fixtureActions } from "./grants.fixture";
import { describe, expect, it, vi } from "vitest";
import { grantNodes } from "$lib/server/app-grants";
import { grantNodeRef } from "$lib/grants/types";
import { fixtureGrant } from "./grants.fixture";

const readGrant = (memory: unknown) =>
  ({ ...fixtureGrant, action: "memory.read", holderKind: "APP" as const, holderId: "app-example", values: { memory } }) as typeof fixtureGrant;

describe("grant node context", () => {
  it("resolves only the known single-node scopes, once per ref", async () => {
    const node = {
      id: "node-example",
      name: "Daily entry",
      urn: "hrn:node:example.test:knowledge:daily",
    };
    const request = vi.fn().mockResolvedValue({ node });
    expect(
      await grantNodes({ request } as never, [fixtureGrant, fixtureGrant], fixtureActions, null),
    ).toEqual({ "node-example": node });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]).toEqual({ ref: "node-example" });
    for (const values of [
      { entryNode: "*" },
      { entryNode: ["one", "two"] },
      null,
    ])
      expect(grantNodeRef({ ...fixtureGrant, values }, fixtureActions)).toBeNull();
    expect(
      grantNodeRef({ ...fixtureGrant, action: "future.action" }, fixtureActions),
    ).toBeNull();
  });
  it("does not invent identity or disclose refusal text for unreadable nodes", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ node: null })
      .mockRejectedValueOnce(Error("private content"));
    expect(await grantNodes({ request } as never, [fixtureGrant], fixtureActions, null)).toEqual({
      "node-example": null,
    });
    expect(await grantNodes({ request } as never, [fixtureGrant], fixtureActions, null)).toEqual({
      "node-example": null,
    });
  });
  it("never expands a page into more than twenty identity reads", async () => {
    const request = vi.fn().mockResolvedValue({ node: null });
    await grantNodes(
      { request } as never,
      Array.from({ length: 21 }, (_, i) => ({
        ...fixtureGrant,
        values: { entryNode: `node-${i}` },
      })),
      fixtureActions,
      null,
    );
    expect(request).toHaveBeenCalledTimes(20);
  });
  // #2688: a memory id is not a node ref — node(ref:) answers null for one,
  // so every named memory would render "unavailable" on reload if it were read
  // that way (local review of b92cced7). Each kind of subject goes to its own
  // query; form (a)'s organization value is not a memory and gets no read.
  it("reads named memories with memory(ref:) and node refs with node(ref:)", async () => {
    const memory = {
      id: "mem-a",
      name: "Design notes",
      urn: "hrn:mem:example.test:design",
    };
    const node = {
      id: "node-example",
      name: "Daily entry",
      urn: "hrn:node:example.test:knowledge:daily",
    };
    const request = vi.fn(async (q: string, v: { ref?: string }) =>
      q.includes("GrantSubjectMemory")
        ? { memory: v.ref === "mem-a" ? memory : { ...memory, id: v.ref! } }
        : { node },
    );
    expect(
      await grantNodes(
        { request } as never,
        [
          fixtureGrant,
          readGrant("org-1"),
          readGrant(["mem-a", "mem-a", "mem-b"]),
        ],
        fixtureActions,
        "org-1",
      ),
    ).toEqual({
      "node-example": node,
      "mem-a": memory,
      "mem-b": { ...memory, id: "mem-b" },
    });
    const queries = request.mock.calls.map(([q]) => q);
    expect(queries.filter((q) => q.includes("GrantSubjectMemory"))).toHaveLength(2);
    expect(queries.filter((q) => q.includes("GrantSubjectNode"))).toHaveLength(1);
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining("GrantSubjectMemory"),
      { ref: "mem-a" },
    );
    expect(request).toHaveBeenCalledWith(
      expect.stringContaining("GrantSubjectNode"),
      { ref: "node-example" },
    );
    // The organization form names the org id, which is not a memory: no read.
    expect(request).not.toHaveBeenCalledWith(expect.anything(), { ref: "org-1" });
  });
  it("answers an unreadable or refusing memory read with null, never an invented URN", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ memory: null })
      .mockRejectedValueOnce(Error("private content"));
    expect(
      await grantNodes({ request } as never, [readGrant("mem-a"), readGrant("mem-b")], fixtureActions, "org-1"),
    ).toEqual({ "mem-a": null, "mem-b": null });
  });
  it("answers a beyond-cap id with itself instead of a read", async () => {
    // Node refs are planned first, so a page whose rows each name a node
    // leaves little room for memories: 19 node refs leave room for exactly
    // one memory id — mem-a is read, and the ids beyond the room cost no read
    // and answer with themselves, so the row shows the id it knows instead of
    // the stronger "Memory unavailable".
    const request = vi.fn().mockResolvedValue({ node: null });
    const rows = [
      ...Array.from({ length: 19 }, (_, i) => ({
        ...fixtureGrant,
        values: { entryNode: `node-${i}` },
      })),
      readGrant(["mem-a", "mem-b", "mem-c"]),
    ];
    const nodes = await grantNodes({ request } as never, rows, fixtureActions, "org-1");
    expect(nodes).toMatchObject({
      "mem-a": null,
      "mem-b": { id: "mem-b", name: "mem-b" },
      "mem-c": { id: "mem-c", name: "mem-c" },
    });
    expect(request).toHaveBeenCalledTimes(20);
    expect(request).toHaveBeenCalledWith(expect.anything(), { ref: "mem-a" });
    for (const ref of ["mem-b", "mem-c"])
      expect(request).not.toHaveBeenCalledWith(expect.anything(), { ref });
  });
  it("keeps the page scan bound", async () => {
    const request = vi.fn().mockResolvedValue({ node: null });
    await grantNodes(
      { request } as never,
      [
        // Twenty grants fill the page scan; the twenty-first contributes nothing.
        ...Array.from({ length: 20 }, (_, i) => ({
          ...fixtureGrant,
          values: { entryNode: `node-${i}` },
        })),
        readGrant(["mem-late"]),
      ],
      fixtureActions,
      "org-1",
    );
    expect(request).toHaveBeenCalledTimes(20);
    expect(request).not.toHaveBeenCalledWith(expect.anything(), { ref: "mem-late" });
    // The same string reached as a node ref and as a named memory reads once
    // per kind — two reads, one identity each, both inside the shared cap.
    request.mockClear();
    await grantNodes(
      { request } as never,
      [fixtureGrant, readGrant("node-example")],
      fixtureActions,
      "org-1",
    );
    expect(request).toHaveBeenCalledTimes(2);
  });
});
