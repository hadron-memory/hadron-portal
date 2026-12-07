// portal#2910: a saved view's property filter or sort that the server refused stays dropped when the
// view is reopened or the tab remounts with it active, without rewriting the stored view (the gate
// holder's ruling on #2839 condition 5: a per-session marker meets it). The marker lives in
// sessionStorage under `nodes-tab:refused:<listKey>:<view id>` and holds the refused `where` text and/or
// the refused `sortProperty` as JSON text, so it ends with the tab session and is never part of a view.
//
// Every access is wrapped: a blocked, full or throwing store degrades to "send once, drop, notice".

export interface RefusedQuery {
  where?: string;
  sortProperty?: string;
}
type Key = keyof RefusedQuery;

const keyFor = (listKey: string, viewId: string): string => `nodes-tab:refused:${listKey}:${viewId}`;

export function readRefusal(listKey: string, viewId: string): RefusedQuery {
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(keyFor(listKey, viewId)) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return {};
    const { where, sortProperty } = parsed as Record<string, unknown>;
    return {
      ...(typeof where === 'string' && where !== '' ? { where } : {}),
      ...(typeof sortProperty === 'string' && sortProperty !== '' ? { sortProperty } : {}),
    };
  } catch {
    return {};
  }
}

function write(listKey: string, viewId: string, next: RefusedQuery): void {
  try {
    const key = keyFor(listKey, viewId);
    if (next.where === undefined && next.sortProperty === undefined) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* the refusal is not remembered: the next load sends once, drops, and says so */
  }
}

/** Remember refused values for a view, keeping what it already holds for the other key. */
export function rememberRefusal(listKey: string, viewId: string, refused: RefusedQuery): void {
  write(listKey, viewId, { ...readRefusal(listKey, viewId), ...refused });
}

/** What was remembered for these no longer stands: the server accepted the value, or the view was saved. */
export function forgetRefusal(listKey: string, viewId: string, keys: readonly Key[]): void {
  const held = readRefusal(listKey, viewId);
  if (!keys.some((k) => held[k] !== undefined)) return;
  for (const k of keys) delete held[k];
  write(listKey, viewId, held);
}
