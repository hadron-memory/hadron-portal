import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { chromiumControlsGate } from './chromium-controls-gate.mjs';

// portal#3114. CI's browser group sets REQUIRE_CHROMIUM_CONTROLS=1, so a missing browser fails there
// by name instead of skipping; the unit-test job installs none and skips.
const gate = chromiumControlsGate({
  required: process.env.REQUIRE_CHROMIUM_CONTROLS === '1',
  executablePath: () => chromium.executablePath(),
  exists: existsSync,
});
if (gate.mode === 'fail') {
  it('Chromium is available for the required native controls', () => {
    throw new Error(gate.reason);
  });
}

/** Run the real entrypoint with one control preloaded. */
function run(control: string) {
  const r = spawnSync(
    'node',
    ['--import', './scripts/lib/install-grant-report-control.mjs', 'scripts/test-install-grant-report-layout.mjs'],
    { env: { ...process.env, REPORT_CONTROL: control }, encoding: 'utf8', timeout: 150_000 },
  );
  expect(r.error, 'entrypoint must complete, not time out or fail to spawn').toBeUndefined();
  const output = `${r.stdout}\n${r.stderr}`;
  expect(output).toContain(`CONTROL ACTIVE: ${control}`);
  expect(r.status).not.toBe(0);
  return output;
}

describe.skipIf(gate.mode !== 'run')('install grant report layout failure controls (#3114)', { timeout: 180_000 }, () => {
  it('names a Vite full reload under a leg, not the page.evaluate error it causes', () => {
    const output = run('vite-reload');
    expect(output).toContain('ViteReloadError: 390px light: Vite sent 1 full reload(s) under the mounted fixture');
    expect(output).not.toMatch(/^page\.evaluate: /m);
  });

  it('fails a broken layout with its own message', () => {
    const output = run('page-overflow');
    expect(output).toContain('390px light: page overflow (short)');
    expect(output).not.toContain('ViteReloadError');
  });
});
