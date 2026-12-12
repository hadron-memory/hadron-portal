import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { inspectRepository } from './repository';
import { validateFindings, type Exception } from './amber-guard';

it('has no unreviewed weak amber text or unresolved dynamic class expressions', () => {
  const baseline = JSON.parse(readFileSync('scripts/amber-guard/exceptions.json', 'utf8')) as {
    unresolvedReason: string;
    unresolved: Array<Omit<Exception, 'reason'> & { reason?: string }>;
    weak: Exception[];
  };
  const exceptions = [...baseline.weak, ...baseline.unresolved.map((x) => ({ ...x, reason: x.reason ?? baseline.unresolvedReason }))];
  const findings = inspectRepository(process.cwd());
  const unresolved = findings.filter((x) => x.kind === 'unresolved').length;
  // The baseline is explicit, not proof that runtime-generated classes are safe.
  // A changed expression or an additional occurrence must be reviewed.
  console.warn(`Amber guard: ${unresolved} existing unresolved class, style, spread or HTML occurrences are explicitly tracked; runtime values remain unproven.`);
  expect(validateFindings(findings, exceptions)).toEqual([]);
}, 30000);
