import { describe, expect, it } from "vitest";
import { readTarget } from "$lib/grants/read-targets";
import type { Grant } from "$lib/grants/types";

const readGrant = (memory: unknown): Grant =>
  ({
    id: "g1",
    appId: "app-a",
    action: "memory.read",
    holderKind: "APP",
    holderId: "app-a",
    values: { memory },
    reason: "r",
    startsAt: null,
    expiresAt: null,
    maxUses: null,
    useCount: 0,
    createdAt: "2026-11-01T00:00:00Z",
    activatedAt: null,
    revokedAt: null,
    holderDepartedAt: null,
    allows: false,
  }) as Grant;

describe("readTarget", () => {
  it("names the organization when the single value is the App's own organization id", () => {
    expect(readTarget(readGrant("org-1"), "org-1")).toEqual({
      kind: "organization",
    });
  });
  it("names one memory when the single value is not the organization id", () => {
    // A single memory id is also a plain string: only the App's organizationId
    // separates form (a) from form (b) (hadron-portal#2688).
    expect(readTarget(readGrant("mem-9"), "org-1")).toEqual({
      kind: "memories",
      ids: ["mem-9"],
    });
  });
  it("names one memory for a single value when the App has no organization", () => {
    // A personal App cannot hold form (a): its organizationId is null.
    expect(readTarget(readGrant("mem-9"), null)).toEqual({
      kind: "memories",
      ids: ["mem-9"],
    });
  });
  it("names each memory of a list", () => {
    expect(readTarget(readGrant(["mem-1", "mem-2", "mem-1b"]), "org-1")).toEqual(
      { kind: "memories", ids: ["mem-1", "mem-2", "mem-1b"] },
    );
  });
  it("leaves a non-memory.read grant to the existing node and raw-value paths", () => {
    const grant = { ...readGrant("org-1"), action: "schedule.create" } as Grant;
    expect(readTarget(grant, "org-1")).toBeNull();
  });
  it.each([
    ["no memory key", { other: "mem-1" }],
    ["non-string single value", { memory: 42 }],
    ["empty list", { memory: [] }],
    ["list with a non-string entry", { memory: ["mem-1", 7] }],
  ])("returns null when %s", (_label, memory) => {
    expect(readTarget(readGrant(memory), "org-1")).toBeNull();
  });
  it.each([
    ["values is an array", ["mem-1"]],
    ["values is a bare string", "mem-1"],
    ["values is null", null],
  ])("returns null when %s", (_label, values) => {
    const grant = { ...readGrant("mem-1"), values } as Grant;
    expect(readTarget(grant, "org-1")).toBeNull();
  });
});
