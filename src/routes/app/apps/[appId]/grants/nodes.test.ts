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
      await grantNodes({ request } as never, [fixtureGrant, fixtureGrant], fixtureActions),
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
    expect(await grantNodes({ request } as never, [fixtureGrant], fixtureActions)).toEqual({
      "node-example": null,
    });
    expect(await grantNodes({ request } as never, [fixtureGrant], fixtureActions)).toEqual({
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
    );
    expect(request).toHaveBeenCalledTimes(20);
  });
  // #2688: the memories a memory.read grant names resolve like node refs —
  // one read per distinct id, null for an unreadable one, never an invented
  // URN. Form (a)'s organization value is NOT a memory and gets no read.
  it("resolves the memories a memory.read grant names, and not the organization", async () => {
    const memory = {
      id: "mem-a",
      name: "Design notes",
      urn: "hrn:mem:example.test:design",
    };
    const request = vi.fn().mockResolvedValue({ node: memory });
    expect(
      await grantNodes(
        { request } as never,
        [readGrant("org-1"), readGrant(["mem-a", "mem-a", "mem-b"])],
        fixtureActions,
        "org-1",
      ),
    ).toEqual({ "mem-a": memory, "mem-b": memory });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledWith(expect.anything(), { ref: "mem-a" });
    expect(request).toHaveBeenCalledWith(expect.anything(), { ref: "mem-b" });
  });
  it("keeps the page scan bound and dedups an id named as node and as memory", async () => {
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
    // The same id reached as a node ref and as a named memory reads once.
    request.mockClear();
    await grantNodes(
      { request } as never,
      [fixtureGrant, readGrant("node-example")],
      fixtureActions,
      "org-1",
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
});
