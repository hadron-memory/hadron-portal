// portal#2961: mounts the real NodeList with one short-typed and one long-typed node, for
// scripts/test-node-list-type-cell-layout.mjs. Loaded through Vite so `$lib` aliases and the
// component's own Svelte compile apply.
import { flushSync, mount, unmount } from 'svelte';
import NodeList from '../../components/NodeList.svelte';

const node = (id: string, nodeType: string) => ({
  id, memoryId: 'm1', memory: { id: 'm1', urn: 'hrn:mem:acme.com:m', name: 'm' }, nodeType, loc: `l:${id}`, name: id, description: null, tags: [],
});

export function mountTypeCells(target: HTMLElement): () => void {
  const page = mount(NodeList, {
    target,
    props: { nodes: [node('short', 'system'), node('long', 'decision-record-with-a-long-name')], memoryUrn: 'hrn:mem:acme.com:m' } as never,
  });
  flushSync();
  return () => unmount(page);
}
