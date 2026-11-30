import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import Page from "./+page.svelte";
import { mountComponent } from "$lib/test/mountComponent";
import { beginEnhanced, submitEnhanced } from "$lib/test/stubs/app-forms";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import {
  navigationCalls,
  resetNavigationGuards,
  navigationHooks,
  resetNavigationCalls,
} from "$lib/test/stubs/app-navigation";
import { grantsFixture, fixtureGrant } from "./grants.fixture";
import { grantError } from "$lib/grants/types";
import {
  announcedStatusRegion,
  idleStatusRegions,
} from "$lib/test/firstPopulatedStatusText";
let mounted: ReturnType<typeof mountComponent> | undefined;
beforeEach(() => {
  setStubPage("http://localhost/app/apps/app-example/grants", {
    appId: "app-example",
  });
  resetNavigationCalls();
  resetNavigationGuards();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => listFixture() }),
  );
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  resetStubPage();
  vi.unstubAllGlobals();
  resetNavigationCalls();
});
const setup = () => {
  mounted = mountComponent(Page, {
    data: grantsFixture(),
    form: null,
  } as never);
  flushSync();
  return mounted.target.querySelector<HTMLFormElement>(
    'form[action*="/create"]',
  )!;
};
const listFixture = () => {
  const d = grantsFixture();
  return {
    appId: d.app.id,
    viewerId: "person-example",
    offset: 0,
    actionDefinitions: d.actionDefinitions,
    actionDefinitionsFailed: false,
    grants: d.grants,
    holders: d.holders,
    nodes: { "node-example": null },
  };
};
const success = {
  type: "success" as const,
  status: 200,
  data: { grant: fixtureGrant, operation: "create", appId: "app-example" },
};
describe("Grants create response boundary", () => {
  it("keeps values on failure and prevents duplicate submits while waiting", async () => {
    const form = setup();
    const update = vi.fn(async () => {});
    const finish = await beginEnhanced(form, { update });
    expect((await submitEnhanced(form)).cancelled).toBe(true);
    await finish({
      type: "failure",
      status: 400,
      data: { error: "Choose a holder" },
    });
    expect(update).toHaveBeenCalledWith({ reset: false, invalidateAll: false });
    expect(navigationCalls).toHaveLength(0);
    expect((await submitEnhanced(form)).cancelled).toBe(false);
  });
  it.each([undefined, "error"])(
    "shows fixed feedback for a non-action %s response without replay",
    async (type) => {
      const form = setup();
      const reason = form.querySelector<HTMLInputElement>('[name="reason"]')!;
      reason.value = "Keep this draft";
      const update = vi.fn(async () => {});
      await (
        await beginEnhanced(form, { update })
      )({ type, status: 403, error: { message: "raw proxy secret" } } as never);
      flushSync();
      expect(mounted!.target.textContent).toContain(
        "The grant request could not be completed. Refresh before trying again.",
      );
      expect(mounted!.target.textContent).not.toContain("raw proxy secret");
      expect(reason.value).toBe("Keep this draft");
      expect(update).not.toHaveBeenCalled();
      expect(navigationCalls).toHaveLength(0);
    },
  );
  it("applies successful response before refreshing and reports a failed refresh without replay", async () => {
    const form = setup();
    const update = vi.fn(async () => {});
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response);
    await (
      await beginEnhanced(form, { update })
    )(success);
    flushSync();
    expect(update).toHaveBeenCalledWith({ reset: true, invalidateAll: false });
    expect(mounted!.target.textContent).toContain(
      "Grant created, but the list could not refresh",
    );
    expect(navigationCalls).toHaveLength(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each(["unmount", "App change"])(
    "ignores a response after %s",
    async (kind) => {
      const form = setup();
      const update = vi.fn(async () => {});
      const finish = await beginEnhanced(form, { update });
      if (kind === "unmount") {
        mounted!.unmount();
        mounted = undefined;
      } else
        setStubPage("http://localhost/app/apps/other/grants", {
          appId: "other",
        });
      await finish(success);
      expect(update).not.toHaveBeenCalled();
      expect(navigationCalls).toHaveLength(0);
    },
  );
});

describe("inline grant revoke", () => {
  it("focuses Cancel, shows the returned row in place and exposes detail state", async () => {
    setup();
    const row = mounted!.target.querySelector("tbody tr")!;
    (row.querySelector("form button") as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
    expect(document.activeElement?.textContent).toBe("Cancel");
    const form = row.querySelector<HTMLFormElement>("form")!;
    const finish = await beginEnhanced(form);
    await finish({
      type: "success",
      status: 200,
      data: { grant: { ...fixtureGrant, revokedAt: "2026-11-12T12:00:00Z" } },
    });
    flushSync();
    expect(row.textContent).toContain("Revoked at 2026-11-12T12:00:00Z");
    expect(document.activeElement?.textContent).toBe("Revoke");
    const details = row.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    )!;
    expect(details.getAttribute("aria-expanded")).toBe("false");
    details.click();
    flushSync();
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(row.textContent).toContain("2026-11-12T12:00:00Z");
    const repeat = await beginEnhanced(form);
    await repeat({
      type: "success",
      status: 200,
      data: {
        grant: { ...fixtureGrant, revokedAt: "2026-11-12T12:00:00Z" },
        alreadyRevoked: true,
      },
    });
    flushSync();
    expect(row.textContent).toContain(
      "Already revoked at 2026-11-12T12:00:00Z",
    );
  });
});

describe("grant page search", () => {
  it("filters the actual rows and can restore a match by reason", () => {
    setup();
    const root = mounted!.target;
    const toggle = [...root.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Search, views"),
    )!;
    toggle.click();
    flushSync();
    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Search grants on this page"]',
    )!;
    input.value = "no-such-grant";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(root.querySelectorAll("tbody tr")).toHaveLength(0);
    input.value = "daily documentation";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(root.querySelectorAll("tbody tr")).toHaveLength(1);
  });
});

const pickableMemories = [
  {
    id: "mem-a",
    name: "Design notes",
    loc: "design",
    urn: "hrn:mem:example.test:design",
  },
  {
    id: "mem-b",
    name: "Handbook",
    loc: "handbook",
    urn: "hrn:mem:example.test:handbook",
  },
];

describe("ask for read access (#2688)", () => {
  const askSetup = (over: Partial<ReturnType<typeof grantsFixture>> = {}) => {
    mounted = mountComponent(Page, {
      data: { ...grantsFixture(), memories: { kind: "ok" as const, value: pickableMemories }, ...over },
      form: null,
    } as never);
    flushSync();
    return mounted.target.querySelector<HTMLFormElement>(
      'form[action*="/askRead"]',
    )!;
  };
  it("a successful ask restores the form's choice after kit resets it", async () => {
    const form = askSetup();
    // kit's success path runs form.reset() inside update({ reset: true });
    // the bind:group handler then nulls the choice (no radio carries a
    // checked default), so the pipeline's reset must put it back — or the
    // Ask button sits enabled with no form picked.
    const update = vi.fn(
      async (o?: { reset?: boolean; invalidateAll?: boolean }) => {
        if (o?.reset) form.reset();
      },
    );
    await (
      await beginEnhanced(form, { update })
    )({
      type: "success",
      status: 200,
      data: {
        grant: { ...fixtureGrant, action: "memory.read", holderKind: "APP" },
        operation: "askRead",
        appId: "app-example",
      },
    });
    flushSync();
    const org = form.querySelector<HTMLInputElement>(
      'input[name="form"][value="org"]',
    )!;
    const memories = form.querySelector<HTMLInputElement>(
      'input[name="form"][value="memories"]',
    )!;
    expect(org.checked).toBe(true);
    expect(memories.checked).toBe(false);
    expect(form.querySelectorAll('input[name="memoryId"]').length).toBe(0);
  });
  it("offers both forms with who signs and what each reaches", () => {
    const form = askSetup();
    const text = mounted!.target.textContent!;
    expect(form.querySelector<HTMLInputElement>('input[name="form"][value="org"]')).toBeTruthy();
    expect(form.querySelector<HTMLInputElement>('input[name="form"][value="memories"]')).toBeTruthy();
    expect(text).toContain("The organization’s knowledge");
    expect(text).toContain(
      "A live admin or owner of the organization signs it. It reaches this App’s runs only, never its keys.",
    );
    expect(text).toContain("Specific memories");
    // Delta (a): the one-signer rule rides the radio's help text, and the
    // picker's note says it again while the memories are chosen.
    expect(text).toContain(
      "One person who manages every memory named signs it.",
    );
  });
  it("offers no organization form on a personal App", () => {
    const form = askSetup({
      app: { ...grantsFixture().app, organizationId: null },
    });
    expect(
      form.querySelector<HTMLInputElement>('input[name="form"][value="org"]'),
    ).toBeNull();
    expect(
      (form.querySelector<HTMLInputElement>('input[name="form"][value="memories"]') as HTMLInputElement)
        .checked,
    ).toBe(true);
  });
  it("picks memories through the shared picker and posts one field per pick", () => {
    const form = askSetup();
    const memories = form.querySelector<HTMLInputElement>('input[name="form"][value="memories"]')!;
    memories.click();
    flushSync();
    const ask = [...form.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Choose memories"),
    )!;
    expect((ask as HTMLButtonElement).disabled).toBe(false);
    ask.click();
    flushSync();
    const select = (name: string) =>
      [...document.querySelectorAll("button")].find((b) =>
        b.getAttribute("aria-label")?.includes(name),
      ) as HTMLButtonElement;
    select("Design notes").click();
    select("Handbook").click();
    flushSync();
    // The picker says the one-signer rule itself (delta a).
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "One person must manage every memory named.",
    );
    (
      [...document.querySelectorAll("button")].find((b) =>
        b.textContent === "Done",
      ) as HTMLButtonElement
    ).click();
    flushSync();
    const ids = [
      ...form.querySelectorAll<HTMLInputElement>('input[name="memoryId"]'),
    ].map((i) => i.value);
    expect(ids).toEqual(["mem-a", "mem-b"]);
    expect(form.textContent).toContain("Design notes");
    expect(form.querySelector('[title="hrn:mem:example.test:design"]')).not.toBeNull();
    // A picked memory can be taken back off the ask.
    (
      [...form.querySelectorAll("button")].find((b) =>
        b.getAttribute("aria-label") === "Remove Design notes",
      ) as HTMLButtonElement
    ).click();
    flushSync();
    expect(
      [...form.querySelectorAll<HTMLInputElement>('input[name="memoryId"]')].map((i) => i.value),
    ).toEqual(["mem-b"]);
  });
  it("keeps Ask disabled until the memories form names one", () => {
    const form = askSetup();
    const submit = [...form.querySelectorAll("button")].find((b) =>
      b.textContent === "Ask",
    ) as HTMLButtonElement;
    // The organization form is a complete choice on its own.
    expect(submit.disabled).toBe(false);
    form.querySelector<HTMLInputElement>('input[name="form"][value="memories"]')!.click();
    flushSync();
    expect(submit.disabled).toBe(true);
    // The Choose button opens the picker; the row Select adds the memory.
    ([...form.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Choose memories"),
    ) as HTMLButtonElement).click();
    flushSync();
    ([...document.querySelectorAll("button")]
      .find((b) => b.getAttribute("aria-label")?.includes("Design notes"))!
    ).click();
    flushSync();
    expect(submit.disabled).toBe(false);
  });
  it("shows the ask refusal beside the ask form, not only at the page top", () => {
    // `form` is a mount prop (the harness has no setForm): mount with the
    // refusal already on it, the state an enhance callback lands in. The
    // inline alert region is mounted even before any refusal: a failure is
    // announced as a content change inside a region that stays put, never by
    // inserting a populated one
    // (hrn:node:hadronmemory.com:hadron-portal:review:live-region-persistent-not-conditionally-mounted).
    const bare = askSetup();
    const bareInline = [...bare.querySelectorAll("p[role='alert']")];
    expect(bareInline.length).toBeGreaterThan(0);
    expect(
      bareInline.map((p) => p.textContent).join("\n"),
    ).not.toContain("One of the memories named");
    // One mounted page at a time: the harness tears down only the last
    // `mounted`, and a leaked DataTable keeps observing into the next test.
    mounted!.unmount();
    mounted = mountComponent(Page, {
      data: { ...grantsFixture(), memories: { kind: "ok" as const, value: pickableMemories } },
      form: {
        error: "One of the memories named is not allowed for this grant.",
        operation: "askRead",
        appId: "app-example",
      },
    } as never);
    flushSync();
    const form = mounted.target.querySelector<HTMLFormElement>(
      'form[action*="/askRead"]',
    )!;
    const outside = [...mounted.target.querySelectorAll("p[role='alert']")].filter(
      (p) => !form.contains(p),
    );
    expect(outside.map((p) => p.textContent).join("\n")).not.toContain(
      "One of the memories named",
    );
    const inline = [...form.querySelectorAll("p[role='alert']")].find((p) =>
      p.textContent?.includes("One of the memories named"),
    );
    expect(inline).toBeTruthy();
    // The region count does not change with the refusal's arrival.
    expect(form.querySelectorAll("p[role='alert']").length).toBe(
      bareInline.length,
    );
  });
  it("announces a failed ask only under the ask form, never twice", async () => {
    const form = askSetup();
    await (
      await beginEnhanced(form, { update: vi.fn(async () => {}) })
    )({ type: "error", status: 500, error: { message: "unreachable" } } as never);
    flushSync();
    const fixed = "The grant request could not be completed. Refresh before trying again.";
    expect(form.textContent).toContain(fixed);
    const createForm = mounted!.target.querySelector<HTMLFormElement>(
      'form[action*="/create"]',
    )!;
    expect(
      [...createForm.querySelectorAll("p[role='alert']")].map((p) => p.textContent).join("\n"),
    ).not.toContain(fixed);
  });
});

describe("grants form follow-ups (#2737)", () => {
  const manyMemories = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `mem-${i}`,
      name: `Memory ${i}`,
      loc: `m${i}`,
      urn: `hrn:mem:example.test:m${i}`,
    }));
  const mountAsk = (n: number) => {
    mounted = mountComponent(Page, {
      data: { ...grantsFixture(), memories: { kind: "ok" as const, value: manyMemories(n) } },
      form: null,
    } as never);
    flushSync();
    return mounted.target.querySelector<HTMLFormElement>('form[action*="/askRead"]')!;
  };
  it.each([
    ["ask", 'form[action*="/askRead"]'],
    ["create", 'form[action*="/create"]'],
  ])("the max-uses input in the %s form reaches its hint through aria-describedby", (_k, selector) => {
    mounted = mountComponent(Page, { data: grantsFixture(), form: null } as never);
    flushSync();
    const form = mounted.target.querySelector<HTMLFormElement>(selector)!;
    const input = form.querySelector<HTMLInputElement>('input[name="maxUses"]')!;
    const id = input.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    const hint = form.querySelector(`#${CSS.escape(id!)}`);
    expect(hint?.textContent).toContain("Leave empty for no limit");
  });
  // Picks every memory the picker lists, paging through it, and returns the form.
  const pickAll = (n: number) => {
    const form = mountAsk(n);
    form.querySelector<HTMLInputElement>('input[name="form"][value="memories"]')!.click();
    flushSync();
    [...form.querySelectorAll("button")].find((b) => b.textContent?.includes("Choose memories"))!.click();
    flushSync();
    const dialog = () => document.querySelector('[role="dialog"]')!;
    for (let guard = 0; guard < 40; guard++) {
      [...dialog().querySelectorAll<HTMLButtonElement>("button")]
        .filter((b) => b.getAttribute("aria-label")?.startsWith("Select ") && b.getAttribute("aria-disabled") !== "true")
        .forEach((b) => b.click());
      flushSync();
      const next = [...dialog().querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim().startsWith("Next"));
      if (!next || next.disabled) break;
      next.click();
      flushSync();
    }
    return form;
  };
  const valuesMessage = "One of the memories named is not allowed for this grant.";
  it("refuses a 101st distinct memory at the form with the one values message", () => {
    const form = pickAll(101);
    expect(form.querySelectorAll('input[name="memoryId"]')).toHaveLength(100);
    expect(form.textContent).toContain(valuesMessage);
  });
  it("drops the ceiling message when the choice changes to the organization", () => {
    const form = pickAll(101);
    const alert = () => form.querySelector('p[role="alert"]')!.textContent;
    expect(alert()).toContain(valuesMessage);
    const org = form.querySelector<HTMLInputElement>('input[name="form"][value="org"]');
    expect(org).not.toBeNull();
    if (!org) return;
    org.click();
    flushSync();
    expect(alert()).not.toContain(valuesMessage);
  });
  const pressDone = () => {
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent?.trim() === "Done")!
      .click();
    flushSync();
  };
  it("drops the ceiling message from the form and the picker note when Done closes the picker (#2808)", () => {
    const form = pickAll(101);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(valuesMessage);
    pressDone();
    expect(form.textContent).not.toContain(valuesMessage);
    [...form.querySelectorAll("button")].find((b) => b.textContent?.includes("Choose more memories"))!.click();
    flushSync();
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain(valuesMessage);
  });
  it("shows a failed submit after a 101st pick instead of the stale ceiling message (#2808)", async () => {
    const form = pickAll(101);
    const finish = await beginEnhanced(form, { update: vi.fn(async () => {}) });
    await finish({ type: "error", status: 500, error: new Error("down") } as never);
    flushSync();
    const alert = form.querySelector('p[role="alert"]')!.textContent;
    expect(alert).toContain(grantError(null));
    expect(alert).not.toContain(valuesMessage);
  });
  it("does not refuse the 100th", () => {
    const form = pickAll(100);
    expect(form.querySelectorAll('input[name="memoryId"]')).toHaveLength(100);
    expect(form.textContent).not.toContain(valuesMessage);
  });
});

describe("memory.read rows (#2688)", () => {
  const readGrant = (values: unknown, id: string) =>
    ({
      ...fixtureGrant,
      id,
      holderKind: "APP",
      holderId: "app-example",
      action: "memory.read",
      values,
    }) as typeof fixtureGrant;
  it("renders the organization form as words and the named memories as chips", () => {
    mounted = mountComponent(Page, {
      data: {
        ...grantsFixture(),
        grants: {
          items: [
            readGrant({ memory: "org-example" }, "g-org"),
            readGrant({ memory: ["mem-a", "mem-b"] }, "g-mem"),
            readGrant({ memory: "mem-c" }, "g-one"),
          ],
          total: 3,
        },
        holders: {
          "APP:app-example": {
            id: "app-example",
            name: "Documentation team",
            urn: "hrn:app:example.test:team",
          },
        },
        nodes: {
          "mem-a": { id: "mem-a", name: "Design notes", urn: "hrn:mem:example.test:design" },
          "mem-b": null,
          "mem-c": { id: "mem-c", name: "Handbook", urn: "hrn:mem:example.test:handbook" },
        },
      },
      form: null,
    } as never);
    flushSync();
    const rows = [...mounted!.target.querySelectorAll("tbody tr")];
    expect(rows[0].textContent).toContain("The organization’s knowledge");
    expect(rows[1].textContent).toContain("Design notes");
    // The Urn chip renders segmented; the full URN is the value span's title.
    expect(rows[1].querySelector('[title="hrn:mem:example.test:design"]')).not.toBeNull();
    // An unreadable named memory never gets an invented URN.
    expect(rows[1].textContent).toContain("Memory unavailable");
    expect(rows[1].querySelector('[title="hrn:mem:example.test:mem-b"]')).toBeNull();
    expect(rows[1].textContent).toContain("Documentation team");
    expect(rows[2].textContent).toContain("Handbook");
  });
  it("finds a memory.read row by a named memory's name", () => {
    mounted = mountComponent(Page, {
      data: {
        ...grantsFixture(),
        grants: { items: [readGrant({ memory: ["mem-a"] }, "g-mem")], total: 1 },
        holders: {
          "APP:app-example": {
            id: "app-example",
            name: "Documentation team",
            urn: "hrn:app:example.test:team",
          },
        },
        nodes: { "mem-a": { id: "mem-a", name: "Design notes", urn: "hrn:mem:example.test:design" } },
      },
      form: null,
    } as never);
    flushSync();
    const root = mounted!.target;
    const toggle = [...root.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Search, views"),
    )!;
    toggle.click();
    flushSync();
    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Search grants on this page"]',
    )!;
    input.value = "Design notes";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(root.querySelectorAll("tbody tr")).toHaveLength(1);
  });
});

describe("returned grant rows survive table filtering", () => {
  it("keeps the revoked timestamp after the row unmounts and remounts", async () => {
    setup();
    let row = mounted!.target.querySelector("tbody tr")!;
    await (
      await beginEnhanced(row.querySelector("form")!)
    )({
      type: "success",
      status: 200,
      data: { grant: { ...fixtureGrant, revokedAt: "2026-11-12T12:34:00Z" } },
    });
    flushSync();
    const root = mounted!.target;
    [...root.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Search, views"))!
      .click();
    flushSync();
    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Search grants on this page"]',
    )!;
    input.value = "no-such-grant";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(root.querySelectorAll("tbody tr")).toHaveLength(0);
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    row = root.querySelector("tbody tr")!;
    (row.querySelector("button[aria-expanded]") as HTMLButtonElement).click();
    flushSync();
    expect(row.textContent).toContain("2026-11-12T12:34:00Z");
  });
});

it("shows the picked holder URN once below its native choice", () => {
  const form = setup();
  expect(form.textContent).not.toContain("example.test:team:docs");
  const select = form.querySelector<HTMLSelectElement>(
    'select[name="holder"]',
  )!;
  select.value = "WORKER:worker-example";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  flushSync();
  expect(form.textContent).toContain("example.test:team:docs");
});

it("enforces the reason limit by code point and explains an oversized draft", () => {
  const form = setup();
  const input = form.querySelector<HTMLTextAreaElement>('[name="reason"]')!;
  input.value = "a".repeat(2001);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  expect(input.checkValidity()).toBe(false);
  expect(input.validationMessage).toBe(
    "Use at most 2000 characters for the reason.",
  );
  expect(form.textContent).toContain(
    "Use at most 2000 characters for the reason.",
  );
  input.value = "😀".repeat(2000);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
  expect(input.checkValidity()).toBe(true);
});

it("reports the unchanged holder-departure end without claiming a new revocation", async () => {
  setup();
  const row = mounted!.target.querySelector("tbody tr")!;
  await (
    await beginEnhanced(row.querySelector("form")!)
  )({
    type: "success",
    status: 200,
    data: {
      grant: {
        ...fixtureGrant,
        revokedAt: null,
        holderDepartedAt: "2026-11-12T12:00:00Z",
      },
      alreadyRevoked: false,
    },
  });
  flushSync();
  expect(row.textContent).toContain(
    "No change. Holder departed at 2026-11-12T12:00:00Z.",
  );
  expect(row.textContent).not.toContain("Revoked at");
});

describe("grant results are announced in persistent live regions (portal#2375)", () => {
  it("the revoked note lands in the status region the row already had, empty", async () => {
    setup();
    const row = mounted!.target.querySelector("tbody tr")!;
    const idle = idleStatusRegions(row);
    expect(idle.length).toBeGreaterThan(0);
    await (
      await beginEnhanced(row.querySelector("form")!)
    )({
      type: "success",
      status: 200,
      data: { grant: { ...fixtureGrant, revokedAt: "2026-11-12T12:00:00Z" } },
    });
    flushSync();
    const region = announcedStatusRegion(row);
    expect(region?.textContent).toContain("Revoked at 2026-11-12T12:00:00Z");
    expect(idle).toContain(region);
  });

  it("the holder-departed note lands in the same kind of region", async () => {
    setup();
    const row = mounted!.target.querySelector("tbody tr")!;
    const idle = idleStatusRegions(row);
    expect(idle.length).toBeGreaterThan(0);
    await (
      await beginEnhanced(row.querySelector("form")!)
    )({
      type: "success",
      status: 200,
      data: {
        grant: { ...fixtureGrant, revokedAt: null, holderDepartedAt: "2026-11-12T12:00:00Z" },
        alreadyRevoked: false,
      },
    });
    flushSync();
    const region = announcedStatusRegion(row);
    expect(region?.textContent).toContain("Holder departed at 2026-11-12T12:00:00Z");
    expect(idle).toContain(region);
  });

  it("\"Finishing the revoke request…\" fills the status region that was empty before the write", async () => {
    setup();
    const root = mounted!.target;
    const idle = idleStatusRegions(root);
    expect(idle.length).toBeGreaterThan(0);
    const row = root.querySelector("tbody tr")!;
    await beginEnhanced(row.querySelector("form")!);
    flushSync();
    const region = announcedStatusRegion(root);
    expect(region?.textContent).toContain("Finishing the revoke request");
    expect(idle).toContain(region);
  });
});
