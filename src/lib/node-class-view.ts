/**
 * portal#2695 (Holger, 2026-11-28; hrn:node:hadronmemory.com:hadron-dev-team-shared:decisions:2026-11-27-holger-rulings-to-bo-system-nodes-and-roles,
 * sections 8 and 9): a memory is read in one of two views.
 *
 *  - `knowledge`: the reads as they are today, no node type named. The server leaves system nodes out of an
 *    unqualified read (hrn:node:hadronmemory.com:specs:cor:api:090:02), so this is knowledge.
 *  - `instructions`: the reads name `nodeType: "system"`, the instruction class
 *    (hrn:node:hadronmemory.com:specs:cor:dmo:020:04), so only instruction nodes show.
 *
 * Knowledge is the default everywhere except in a system-class memory (an Agent's system memory), where a builder
 * works and the page opens on Instructions. The view rides the URL as `class=`, so a link and a reload keep it.
 * "Both at once" is a third position the UX seat may ask for; it would use `allNodeTypes` (hadron-server#5637).
 */
import { INSTRUCTION_NODE_TYPE } from './definition-nodes';

export type NodeClassView = 'knowledge' | 'instructions';

export const CLASS_VIEW_PARAM = 'class';
export const CLASS_VIEWS: readonly NodeClassView[] = ['knowledge', 'instructions'];

/** The view a memory opens on: Instructions in a system-class memory, Knowledge in every other. */
export function defaultClassView(memoryClass: string | null | undefined): NodeClassView {
  return memoryClass === 'system' ? 'instructions' : 'knowledge';
}

/** The `class` param of a page URL: the view it names, null when absent, undefined for a value that names none (never guessed). */
export function parseClassView(params: URLSearchParams): NodeClassView | null | undefined {
  const raw = params.getAll(CLASS_VIEW_PARAM);
  if (raw.length === 0) return null;
  if (raw.length !== 1) return undefined;
  return (CLASS_VIEWS as readonly string[]).includes(raw[0]) ? (raw[0] as NodeClassView) : undefined;
}

/** The view a page shows: the one its URL names, else the memory's default (an unreadable value falls back to the default). */
export function resolveClassView(params: URLSearchParams, memoryClass: string | null | undefined): NodeClassView {
  return parseClassView(params) ?? defaultClassView(memoryClass);
}

/** The `nodeTypes` a read sends for a view: the instruction class, or null (nothing named: today's read). */
export function classViewNodeTypes(view: NodeClassView): string[] | null {
  return view === 'instructions' ? [INSTRUCTION_NODE_TYPE] : null;
}
