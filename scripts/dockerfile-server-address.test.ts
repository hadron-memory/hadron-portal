import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * AT0.15485: a second Dockerfile takes the server address as a build arg for an
 * image served against another hadron-server, and our own image is built from a
 * Dockerfile that does not change. They are separate FILES on purpose: with a
 * second target in one file, a builder that does not skip unused stages (the
 * legacy one) would build it on every plain `docker build .`, and its required-arg
 * guard would fail our own build (blind and local reviews, portal#3454).
 */

const own = read('../Dockerfile.own-server');
const dflt = read('../Dockerfile');

function read(rel: string): string {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

/** Instructions only, one per line: comments and blank lines are not part of a layer. */
function instructions(src: string): string[] {
  return src.split('\n').filter((l) => l.trim() !== '' && !/^\s*#/.test(l));
}

describe('our own image: Dockerfile is exactly what it was', () => {
  // The whole file, instruction by instruction. Any added ARG, ENV, stage or
  // changed command is a change to the image we ship and must be a decision, not
  // a side effect of an own-server change.
  it('has the instructions it had before AT0.15485', () => {
    expect(instructions(dflt)).toEqual([
      'FROM node:22-alpine AS build',
      'RUN apk add --no-cache curl gnupg && \\',
      "    curl -sLf --retry 3 --tlsv1.2 --proto \"=https\" 'https://cli.doppler.com/install.sh' | sh && \\",
      '    apk del curl gnupg',
      'RUN corepack enable',
      'WORKDIR /app',
      'COPY package.json pnpm-lock.yaml ./',
      'RUN pnpm install --frozen-lockfile',
      'COPY . .',
      'ARG DOPPLER_TOKEN',
      'RUN doppler run -- pnpm run build',
      'FROM node:22-alpine',
      'RUN apk add --no-cache curl gnupg && \\',
      "    curl -sLf --retry 3 --tlsv1.2 --proto \"=https\" 'https://cli.doppler.com/install.sh' | sh && \\",
      '    apk del curl gnupg',
      'WORKDIR /app',
      'COPY --from=build /app/build ./build',
      'COPY --from=build /app/package.json ./',
      'COPY --from=build /app/node_modules ./node_modules',
      'EXPOSE 10400',
      'CMD ["doppler", "run", "--", "node", "build"]',
    ]);
  });

  it('knows nothing of the own-server image', () => {
    expect(dflt).not.toContain('PUBLIC_SERVER_URL');
    expect(dflt).not.toContain('own-server');
  });
});

describe('Dockerfile.own-server', () => {
  const lines = instructions(own);
  const stageFroms = lines.filter((l) => l.startsWith('FROM '));

  it('is a build stage and a runtime stage, the runtime one last', () => {
    expect(stageFroms).toEqual(['FROM node:22-alpine AS build', 'FROM node:22-alpine']);
  });

  it('takes the address as the PUBLIC_SERVER_URL build arg and refuses to build without it', () => {
    expect(lines).toContain('ARG PUBLIC_SERVER_URL');
    expect(own).toMatch(/RUN test -n "\$PUBLIC_SERVER_URL"/);
  });

  it('builds, and only then proves the address was baked', () => {
    const build = lines.indexOf('RUN pnpm run build');
    expect(build).toBeGreaterThan(-1);
    expect(lines.indexOf('RUN node scripts/assert-baked-server-origin.mjs')).toBe(build + 1);
    expect(lines.indexOf('RUN pnpm run build')).toBeGreaterThan(lines.findIndex((l) => l.startsWith('RUN test -n')));
  });

  it('runs no Doppler command and installs no Doppler CLI, anywhere in the file', () => {
    expect(lines.join('\n').toLowerCase()).not.toContain('doppler');
  });

  it('defaults the runtime address to the one baked in, and does not run as root', () => {
    const runtime = lines.slice(lines.lastIndexOf('FROM node:22-alpine'));
    expect(runtime).toContain('ARG PUBLIC_SERVER_URL');
    expect(runtime).toContain('ENV PUBLIC_SERVER_URL=$PUBLIC_SERVER_URL');
    expect(runtime).toContain('USER node');
  });

  it('runs node directly, serves the same port and ships the same three things', () => {
    expect(lines).toContain('CMD ["node", "build"]');
    expect(lines).toContain('EXPOSE 10400');
    for (const p of ['build ./build', 'package.json ./', 'node_modules ./node_modules']) {
      expect(lines).toContain(`COPY --from=build /app/${p}`);
    }
  });

  it('installs the same way our own image does (so the two files cannot drift apart)', () => {
    const shared = [
      'RUN corepack enable',
      'WORKDIR /app',
      'COPY package.json pnpm-lock.yaml ./',
      'RUN pnpm install --frozen-lockfile',
      'COPY . .',
    ];
    for (const file of [instructions(dflt), lines]) {
      const at = file.indexOf(shared[0]);
      expect(file.slice(at, at + shared.length)).toEqual(shared);
    }
  });
});

describe('the CI job that proves the own-server image builds', () => {
  const workflow = readFileSync(new URL('../.github/workflows/own-server-image.yml', import.meta.url), 'utf8');
  const instructions = workflow
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

  it('builds Dockerfile.own-server with a placeholder address', () => {
    expect(instructions).toContain('-f Dockerfile.own-server --build-arg PUBLIC_SERVER_URL="$SERVER"');
    expect(instructions).toMatch(/SERVER: https:\/\/api\.example\.com/);
  });

  it('reads no secret and names no Doppler value', () => {
    expect(instructions).not.toMatch(/secrets\./);
    expect(instructions.toLowerCase()).not.toContain('doppler_token');
  });

  it('pushes nothing and logs in nowhere', () => {
    expect(instructions).not.toMatch(/docker\s+push|--push|docker\s+login|docker\/login-action|push:\s*true/);
  });

  it('runs on every pull request: a src/ change can break the build, so no path filter', () => {
    expect(instructions).not.toMatch(/^\s*paths(-ignore)?:/m);
  });

  it('judges a CSP directive by its tokens, not by a substring that a longer origin would satisfy', () => {
    expect(instructions).not.toContain("connect-src 'self' $SERVER ");
    expect(instructions).toMatch(/grep -qxF "\$SERVER"/);
  });

  it('fails loudly when the container never answers', () => {
    expect(instructions).toMatch(/did not answer/);
  });

  it('uses only example.com addresses', () => {
    const hosts = [...instructions.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]);
    for (const h of hosts) expect(h === 'example.com' || h.endsWith('.example.com') || h === '127.0.0.1').toBe(true);
  });

  it('checks the refusal without the arg, the absence of Doppler and the served CSP', () => {
    expect(instructions).toContain('built without PUBLIC_SERVER_URL');
    expect(instructions).toContain("command -v doppler");
    expect(instructions).toContain('built without PUBLIC_SERVER_URL');
    expect(instructions).toContain('build arg PUBLIC_SERVER_URL is required');
    expect(instructions).toContain('connect-src');
    expect(instructions).toContain('form-action');
  });
});
