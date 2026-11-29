import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * portal#2322 — the App team-health read the dark-team banner shows.
 *
 * Classified like the roster read (app-team-roster.ts): a gate refusal is
 * `hidden` (the viewer is told nothing — the banner is absent, never an
 * error, per the gate's binding reading 2), an outage is `failed`. The
 * portal NEVER decides darkness itself (reading 1): `dark` is the server's
 * field, mapped verbatim, never derived from ages against `windowSeconds`.
 */
const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => request(...a) }) }));
import { loadAppTeamHealth } from './app-team-health';
import { TEAM_HEALTH_QUERY } from './queries';

const gqlError = (code: string) => ({ response: { errors: [{ message: 'server text never shown', extensions: { code } }] } });

beforeEach(() => {
  request.mockReset();
});

describe('loadAppTeamHealth', () => {
  it('maps the server\'s answer verbatim: dark, episodeStart, windowSeconds, workers', async () => {
    const value = {
      dark: true,
      episodeStart: '2026-11-29T07:00:00Z',
      windowSeconds: 1800,
      workers: [{ workerId: 'w1', role: 'portal-engineer', oldestWakeAgeSeconds: 2400 }],
    };
    request.mockResolvedValue({ teamHealth: value });
    const read = await loadAppTeamHealth({ request } as never, 'app-1');
    expect(read).toEqual({ kind: 'ok', value });
    expect(request).toHaveBeenCalledWith(TEAM_HEALTH_QUERY, { appRef: 'app-1' });
  });

  it('a gate refusal is hidden — the same answer a nonexistent App gives, and the viewer is told nothing', async () => {
    for (const code of ['APP_NOT_FOUND', 'FORBIDDEN']) {
      request.mockRejectedValue(gqlError(code));
      await expect(loadAppTeamHealth({ request } as never, 'app-1')).resolves.toEqual({ kind: 'hidden' });
    }
  });

  it('an outage is failed, never a throw, and carries no server text', async () => {
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    await expect(loadAppTeamHealth({ request } as never, 'app-1')).resolves.toEqual({ kind: 'failed' });
    request.mockRejectedValue(new Error('socket hang up'));
    await expect(loadAppTeamHealth({ request } as never, 'app-1')).resolves.toEqual({ kind: 'failed' });
  });
});

describe('TEAM_HEALTH_QUERY (counts and ages only)', () => {
  it('selects only allowlisted health fields — counts and ages, nothing that could carry message text', () => {
    // An allowlist, not a denylist: a camelCase field like messageText or
    // lastMessage slips past any word-match regex, but not past "every
    // identifier in the selection set is one of these".
    const allowed = new Set(['AppTeamHealth', 'appRef', 'ID', 'teamHealth', 'appId', 'dark', 'episodeStart', 'windowSeconds', 'workers', 'workerId', 'role', 'oldestWakeAgeSeconds', 'query']);
    const identifiers = TEAM_HEALTH_QUERY.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
    expect(identifiers.filter((id) => !allowed.has(id))).toEqual([]);
    for (const field of ['dark', 'episodeStart', 'workers', 'workerId', 'role', 'oldestWakeAgeSeconds']) {
      expect(identifiers).toContain(field);
    }
  });

  it('the allowlist refuses a camelCase message field the old regex missed', () => {
    const sneaky = TEAM_HEALTH_QUERY.replace('workerId', 'workerId lastMessage');
    expect(sneaky).toMatch(/lastMessage/);
    expect(sneaky).not.toMatch(/\b(message|prompt|body|content)\b/i); // the old pin is blind to it
    const allowed = new Set(['AppTeamHealth', 'appRef', 'ID', 'teamHealth', 'appId', 'dark', 'episodeStart', 'windowSeconds', 'workers', 'workerId', 'role', 'oldestWakeAgeSeconds', 'query']);
    expect((sneaky.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).filter((id) => !allowed.has(id))).toEqual(['lastMessage']);
  });
});
