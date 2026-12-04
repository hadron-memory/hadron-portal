/**
 * portal#2966: the node page is one component serving every node the reader opens. A form request sent from node A
 * must not be answered onto node B, and B's reader must still learn that A's request may have gone through, because
 * the server may have committed it.
 *
 * `+layout.svelte` of the node route remounts the page per node, so every form belongs to the one node its page
 * instance was made for. When the reader leaves that node the instance is destroyed, and superforms drops every
 * hook of a destroyed form (`events.length = 0` in its `onDestroy`), so a late answer would reach no guard and kit
 * would apply it: a redirect would navigate the reader away from B. So the instance ends its own in-flight requests
 * when it is destroyed: kit returns on an abort before it calls any handler, the answer is never applied, and the
 * instance, which is going away, has no pending state left to get stuck. What the abort cannot tell is whether the
 * server had committed the request, so the reader of the next node is told exactly that: it may or may not have.
 * An abort ends the browser's wait only; the server carries on.
 *
 * The page's own `fetch` saves (the Source editors, revision actions, reorder) are tracked the same way through
 * `begin`/`end`: they pass the signal to their fetch, and a save that outlives the instance never reaches the
 * `invalidateAll()` that would reload the next node.
 */

/** What the next node's reader is told: a request sent from this node, left in flight, outcome unknown. */
export type LateNodeOutcome = { name: string; urn: string };
export type ReportLateOutcome = (outcome: LateNodeOutcome) => void;

/** The context key the node route's layout answers to. */
export const LATE_NODE_OUTCOME = Symbol('late-node-outcome');

/**
 * One tracker per page instance. A form wires `submit(key)` as its `onSubmit` hook and `settled(key)` as its
 * `onResult` hook (superforms runs `onResult` for every answer, an error and a failed client-side validation
 * included, so an entry never outlives its request). At most one request per form is in flight: superforms'
 * default `multipleSubmits: 'prevent'` refuses a second, and a second submit's controller is not recorded.
 */
export function trackNodeRequests(origin: () => LateNodeOutcome, report: ReportLateOutcome | undefined) {
  // Each request keeps the node it was sent from, read when it is sent: by the time the page is destroyed its own
  // data already holds the next node's (QA F1 on portal#2982: the notice named the node the reader had moved to).
  const inflight = new Map<unknown, { controller: AbortController; from: LateNodeOutcome }>();
  let destroyed = false;
  return {
    /** True once the instance has been destroyed: nothing it started may touch the page now shown. */
    get destroyed(): boolean {
      return destroyed;
    },
    /** Starts tracking a request the page makes itself (not through superforms); pass the signal to its `fetch`. */
    // Each call is its own request, ended by its own signal: two saves of one kind may overlap, and the first
    // to finish must not end the second's tracking (Joost F1 and Jamir P2 on portal#2982).
    begin: (): AbortSignal => {
      const controller = new AbortController();
      inflight.set(controller.signal, { controller, from: origin() });
      return controller.signal;
    },
    end: (signal: AbortSignal): void => {
      inflight.delete(signal);
    },
    submit: (key: string) => (event: { controller: AbortController }): void => {
      if (!inflight.has(key)) inflight.set(key, { controller: event.controller, from: origin() });
    },
    settled: (key: string) => (): void => {
      inflight.delete(key);
    },
    /** Ends every request still in flight and reports it once. Call when the page instance is destroyed. */
    abandonAll(): boolean {
      destroyed = true;
      if (inflight.size === 0) return false;
      const sent = [...inflight.values()];
      inflight.clear();
      for (const { controller } of sent) controller.abort();
      for (const { from } of sent) report?.(from);
      return true;
    },
  };
}
