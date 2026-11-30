import { describe, expect, it } from "vitest";
import {
  READ_SUBJECT_REF_CAP,
  readSubjectRefPlan,
  readTarget,
  readableMemoryId,
} from "$lib/grants/read-targets";
import { fixtureActions } from "../../routes/app/apps/[appId]/grants/grants.fixture";
import type { GrantActionDefinition } from "$lib/grants/actions";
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

describe("readableMemoryId", () => {
  it.each([
    ["a plain id", "mem-1", true],
    ["empty", "", false],
    ["a URN", "hrn:mem:example.test:x", false],
    ["a wildcard", "*", false],
    ["an id with a space", "mem 1", false],
    ["an id with a comma", "mem,1", false],
  ])("accepts %s as %s", (_label, id, ok) => {
    expect(readableMemoryId(id as string)).toBe(ok);
  });
});

describe("readSubjectRefPlan", () => {
  const nodeGrant = (ref: string): Grant =>
    ({
      id: "gn",
      appId: "app-a",
      action: "schedule.create",
      holderKind: "WORKER",
      holderId: "worker-a",
      values: { entryNode: ref },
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
  const plan = (grants: Grant[]) =>
    readSubjectRefPlan(
      grants,
      fixtureActions as GrantActionDefinition[],
      "org-1",
    );
  it("plans node refs first, so memory pressure cannot starve a row's node ref", () => {
    // Blind review of b92cced7, P2-1: one early row naming a full cap of
    // memories must not push a later row's node ref out of the plan — the
    // node ref is one per row and bounded by the row count; memories fill
    // only what is left.
    const grants = [
      readGrant(Array.from({ length: READ_SUBJECT_REF_CAP }, (_, i) => `m${i}`)),
      nodeGrant("node-late"),
    ];
    const p = plan(grants);
    expect(p.nodeRefs).toEqual(["node-late"]);
    expect(p.memoryIds).toHaveLength(READ_SUBJECT_REF_CAP - 1);
    expect(p.skipped).toEqual(new Set(["m19"]));
  });
  it("keeps both kinds inside the shared cap", () => {
    const named = READ_SUBJECT_REF_CAP + 5;
    const p = plan([
      nodeGrant("n0"),
      nodeGrant("n1"),
      readGrant(Array.from({ length: named }, (_, i) => `m${i}`)),
    ]);
    expect(p.nodeRefs).toHaveLength(2);
    expect(p.memoryIds).toHaveLength(READ_SUBJECT_REF_CAP - 2);
    expect([...p.skipped]).toHaveLength(named - (READ_SUBJECT_REF_CAP - 2));
    expect(p.memoryIds.length + p.nodeRefs.length).toBe(READ_SUBJECT_REF_CAP);
  });
  it("is total over malformed rows — the plan runs before per-row validation", () => {
    // grantNodeRef and readTarget both answer null on a malformed row, so
    // computing the plan over unvalidated rows cannot throw (blind review of
    // b92cced7, P2-2, conditional on grantNodeRef — pinned so it stays true).
    const malformed = [
      { ...readGrant("mem-1"), values: "junk" },
      { ...readGrant("mem-1"), values: ["mem-1"] },
      { ...readGrant("mem-1"), action: undefined },
      { ...readGrant("mem-1"), values: null },
    ] as unknown as Grant[];
    expect(() => plan(malformed)).not.toThrow();
    expect(plan(malformed)).toEqual({
      nodeRefs: [],
      memoryIds: [],
      skipped: new Set(),
    });
  });
  it("answers null for non-object rows instead of throwing (#2750 item 2)", () => {
    // A row that is itself null throws on the first property access today; a
    // number or string row boxes safely. The plan's totality claim covers both.
    const rows = [null, 42, "junk", undefined, readGrant("mem-1")] as unknown as Grant[];
    expect(() => plan(rows)).not.toThrow();
    expect(plan(rows)).toEqual({ nodeRefs: [], memoryIds: ["mem-1"], skipped: new Set() });
  });
});
