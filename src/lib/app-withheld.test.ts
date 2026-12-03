/** portal#2859 — the member projection: only an explicit null is withheld. */
import { describe, expect, it } from 'vitest';
import { MEMBER_PROJECTION_FIELDS, hasMemberProjection, orNotShown } from './app-withheld';
import { hasChatSurface } from './app-surfaces';
import { chooseAppChatTabRender } from './components/app-chat-tab';

describe('hasMemberProjection', () => {
  it('is true when any of the 12 fields is an explicit null, for each field', () => {
    // An independent list, so a field dropped from the production list is caught (George F4).
    const twelve = ['availableMemberRoles', 'agentTools', 'createUserPermission', 'identifyUserMethod', 'sessionTimeoutSeconds', 'sessionDormancyDays', 'agentSessionsExpire', 'anonymousTtlDays', 'trainingMode', 'surfaces', 'sweepMode', 'attachedMemories'];
    expect([...MEMBER_PROJECTION_FIELDS].sort()).toEqual([...twelve].sort());
    for (const field of twelve) expect(hasMemberProjection({ [field]: null }), field).toBe(true);
  });
  it('is false for real values, a real false/0/[] and a field the query never selected', () => {
    expect(hasMemberProjection({ trainingMode: false, anonymousTtlDays: 0, agentTools: [], surfaces: [], sweepMode: 'OFF' })).toBe(false);
    expect(hasMemberProjection({})).toBe(false);
    expect(hasMemberProjection(null)).toBe(false);
  });
});

describe('orNotShown', () => {
  it('formats a value, words a null, and never turns a real 0 into the withheld text', () => {
    expect(orNotShown(1800, (v) => `${v} seconds`)).toBe('1800 seconds');
    expect(orNotShown(0, (v) => `${v} days`)).toBe('0 days');
    expect(orNotShown(null, (v) => String(v))).toBe('Not shown to you');
  });
});

// Unchanged by portal#2859 (green on main): withheld surfaces follow the rule for no `chat` surface: not offered.
describe('withheld surfaces', () => {
  it('offer no agent-chat tab', () => {
    expect(hasChatSurface(null)).toBe(false);
    expect(chooseAppChatTabRender({ surfaces: null, agentId: 'ag1', agents: [{}], llmReady: true })).toBe('hidden');
  });
});
