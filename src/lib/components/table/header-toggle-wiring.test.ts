/**
 * #2701 — each list that wraps TableFrame hands it the controls it really
 * mounts, so its toggle names exactly those. A wrapper that stops passing a
 * flag falls back to the frame's default ("Search, views & columns") and
 * these fail.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NodeTable from '$lib/components/NodeTable.svelte';
import AgentList from '$lib/components/AgentList.svelte';
import NodeList from '$lib/components/NodeList.svelte';
import { labelText } from '$lib/test/toggleLabel';

const toggleOf = (body: string) => labelText(body.split('data-testid="table-header-toggle"')[1].split('</button>')[0]);

const nodeRow = { id: 'n1', loc: 'a', name: 'Alpha', urn: 'hrn:node:acme.com:m:a' };
const agentRow = { id: 'a1', urn: 'hrn:agent:acme.com:x', name: 'X', orgId: 'o1' };
const listNode = { id: 'n1', memoryId: 'm1', memory: { id: 'm1', urn: 'hrn:mem:acme.com:m', name: 'm' }, nodeType: 'info', loc: 'a', name: 'Alpha', description: null, tags: [] } as any;

describe('the toggle on each list names its controls', () => {
  it('NodeTable: saved views only with a listKey', () => {
    expect(toggleOf(render(NodeTable, { props: { nodes: [nodeRow] } }).body)).toBe('Search & columns');
    expect(toggleOf(render(NodeTable, { props: { nodes: [nodeRow], listKey: 'k-node-table' } }).body)).toBe('Search, views & columns');
  });
  it('AgentList: saved views only with a listKey', () => {
    expect(toggleOf(render(AgentList, { props: { agents: [agentRow] } }).body)).toBe('Search & columns');
    expect(toggleOf(render(AgentList, { props: { agents: [agentRow], listKey: 'k-agent-list' } }).body)).toBe('Search, views & columns');
  });
  it('NodeList: the Children tab in reorder mode holds search only', () => {
    expect(toggleOf(render(NodeList, { props: { nodes: [listNode], orderable: true } }).body)).toBe('Search');
  });
  it('NodeList: the browse list keeps Columns', () => {
    expect(toggleOf(render(NodeList, { props: { nodes: [listNode] } }).body)).toBe('Search & columns');
    expect(toggleOf(render(NodeList, { props: { nodes: [listNode], listKey: 'k-node-list' } }).body)).toBe('Search, views & columns');
    expect(toggleOf(render(NodeList, { props: { nodes: [listNode], hideSearch: true } }).body)).toBe('Columns');
  });
});
