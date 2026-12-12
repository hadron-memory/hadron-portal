// portal#3057 (BLIND F6): the emitted query selects the gated `name` field of Query.memory and nothing wider.
// Mutant: remove `name` from MEMORY_NAME_QUERY.
import { parse, print } from 'graphql';
import { expect, it } from 'vitest';
import { MEMORY_NAME_QUERY } from '$lib/server/queries';

it('MEMORY_NAME_QUERY asks Query.memory(ref) for exactly its name', () => {
  const doc = parse(MEMORY_NAME_QUERY);
  const op = doc.definitions[0] as any;
  expect(op.name.value).toBe('MemoryName');
  expect(op.variableDefinitions.map((v: any) => v.variable.name.value)).toEqual(['ref']);
  const [memory] = op.selectionSet.selections;
  expect(memory.name.value).toBe('memory');
  expect(memory.arguments.map((a: any) => a.name.value)).toEqual(['ref']);
  expect(memory.selectionSet.selections.map((s: any) => s.name.value)).toEqual(['name']);
  expect(print(doc)).toContain('memory(ref: $ref)');
});
