// portal#2838: property columns in the node list, as server-rendered markup.
// The values arrive lazily from the owner; NodeList only renders them.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import NodeList from './NodeList.svelte';

const node = (id: string, name: string) =>
  ({ id, memoryId: 'm1', memory: { id: 'm1', urn: 'hrn:mem:acme.com:mem', name: 'mem' }, nodeType: 'info', loc: name.toLowerCase(), name, description: 'd', tags: [] }) as any;

const cell = (body: string, row: string, field: string) => {
  const tr = body.split('<tr').find((r) => r.includes(`>${row}<`))!;
  const m = tr.match(new RegExp(`data-property-column="${field}"[^>]*>([\\s\\S]*?)</td>`));
  return m ? m[1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim() : null;
};

describe('NodeList property columns (#2838)', () => {
  it('no property column: no property header and no property cell', () => {
    const { body } = render(NodeList, { props: { nodes: [node('n1', 'Alpha')] } });
    expect(body).not.toContain('data-property-column');
  });

  it('a property column shows its field name as the header and the loaded values (acceptance 2)', () => {
    const { body } = render(NodeList, {
      props: { nodes: [node('n1', 'Alpha')], propertyColumns: ['stage', 'fundingUsd'], propertyData: { n1: { stage: 'seed', fundingUsd: 5000000 } } },
    });
    expect(body).toMatch(/<th[^>]*>[\s\S]*?stage[\s\S]*?<\/th>/);
    expect(body).toMatch(/<th[^>]*>[\s\S]*?fundingUsd[\s\S]*?<\/th>/);
    expect(cell(body, 'Alpha', 'stage')).toBe('seed');
    expect(cell(body, 'Alpha', 'fundingUsd')).toBe('5000000');
  });

  it('a missing value, a node with no properties and a row not loaded yet all render blank (acceptance 3)', () => {
    const { body } = render(NodeList, {
      props: {
        nodes: [node('n1', 'Alpha'), node('n2', 'Beta'), node('n3', 'Gamma')],
        propertyColumns: ['stage'],
        propertyData: { n1: { other: 1 }, n2: null },
      },
    });
    expect(cell(body, 'Alpha', 'stage')).toBe('');
    expect(cell(body, 'Beta', 'stage')).toBe('');
    expect(cell(body, 'Gamma', 'stage')).toBe('');
  });

  it('a field named like a built-in column is its own column', () => {
    const { body } = render(NodeList, {
      props: { nodes: [node('n1', 'Alpha')], propertyColumns: ['description'], propertyData: { n1: { description: 'from properties' } } },
    });
    expect(cell(body, 'Alpha', 'description')).toBe('from properties');
  });

  // portal#2871 item 7: only an own property of the row's record is a value.
  for (const field of ['__proto__', 'constructor']) {
    it(`"${field}": blank on a row that lacks it, its value on a row that carries it`, () => {
      const { body } = render(NodeList, {
        props: {
          nodes: [node('n1', 'Alpha'), node('n2', 'Beta')],
          propertyColumns: [field],
          propertyData: { n1: JSON.parse(`{${JSON.stringify(field)}:"own value"}`), n2: {} },
        },
      });
      expect(cell(body, 'Alpha', field)).toBe('own value');
      expect(cell(body, 'Beta', field)).toBe('');
    });
  }
});
