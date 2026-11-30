import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APP_KEY_SCOPES } from './app-key-scopes';
import { grantAppKeyScopeSchema, revokeAppKeyScopeSchema } from '../routes/app/apps/[appId]/schema';

// #2750 item 4: one constant feeds every repetition site of the App key scope
// list. The constant mirrors the server's closed list (hrn:node:hadronmemory.com:specs:cor:aut:010:03,
// hrn:node:hadronmemory.com:specs:cor:acl:140:02); it decides nothing.
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const schemaSrc = read('../routes/app/apps/[appId]/schema.ts');
const pageSrc = read('../routes/app/apps/[appId]/+page.svelte');
const testSrc = read('../routes/app/apps/[appId]/page.client.test.ts');

describe('App key scope literals come from one constant (#2750)', () => {
  it('both zod enums accept exactly the constant', () => {
    for (const schema of [grantAppKeyScopeSchema, revokeAppKeyScopeSchema]) {
      const scope = (schema as unknown as { shape: { scope: { unwrap?: () => { options: string[] }; options?: string[] } } }).shape.scope;
      const options = scope.options ?? scope.unwrap?.().options;
      expect(options).toEqual([...APP_KEY_SCOPES]);
    }
  });

  it('the schema file derives its enums from the constant, not from literals', () => {
    expect(schemaSrc).toMatch(/from\s+'\$lib\/app-key-scopes'/);
    expect(schemaSrc).not.toMatch(/'grant:read'/);
    expect(schemaSrc.match(/z\.enum\(\s*APP_KEY_SCOPES\s*\)/g)).toHaveLength(2);
  });

  it('the expected-options array in the dialog test derives from the constant', () => {
    expect(testSrc).toMatch(/from\s+'\$lib\/app-key-scopes'/);
    expect(testSrc).not.toMatch(/'host:operate',\s*'grant:read'/);
  });

  // #2782: the App page's two remaining repetition sites.
  it('the App page renders the grant dialog options from the constant', () => {
    expect(pageSrc).toMatch(/from\s+'\$lib\/app-key-scopes'/);
    expect(pageSrc).not.toMatch(/<option value="(attention:deliver|grant:read)">/);
    expect(pageSrc).toMatch(/\{#each APP_KEY_SCOPES as/);
  });

  it('heldScopesOf is typed on AppKeyScope and tests membership against the constant', () => {
    const body = pageSrc.slice(pageSrc.indexOf('const heldScopesOf'), pageSrc.indexOf('const revokeScopeMenuItem'));
    expect(body).toMatch(/AppKeyScope\[\]/);
    expect(body).toMatch(/APP_KEY_SCOPES[^\n]*\.includes/);
    expect(body).not.toMatch(/'host:operate'|'grant:read'|'attention:deliver'/);
  });
});
