declare global {
  namespace App {
    interface Locals {
      user: {
        id: string;
        githubUsername: string | null;
        email: string | null;
        name: string | null;
        avatarUrl: string | null;
        roles: string[];
      } | null;
      token: string | null;
      // Admin impersonation: set when the hadron_impersonation cookie holds a
      // live impersonation JWT. `token`/`user` then reflect the TARGET (the
      // server enforces read-only + shared-org scope); `actorUserId` is the
      // admin from the untouched hadron_token cookie, for the banner.
      impersonation: {
        sessionId: string;
        actorUserId: string;
        orgId: string;
        expiresAt: number; // epoch ms
      } | null;
    }
    namespace Superforms {
      type Message = { type: 'success' | 'error'; text: string; action?: { label: string; href: string }; grantRequests?: import('$lib/grants/install-report').InstallGrantReport; grantAppId?: string; /** portal#2979: the grant-requests report of the other install doors, and where a create that stayed to show it goes. */ grantOutcome?: import('$lib/grants/door-report').DoorGrantOutcome; createdHref?: string; /** Set only by `postFailureOnError`: the POST got no answer, so the outcome is unconfirmed. */ unconfirmed?: true; /** Set only by the node page's `updateEdges` on a failure: what the node held after the failed save, read back; `incomplete` when that read failed and it is only what the save's own calls answered (portal#2834). */ edgesApplied?: import('$lib/edge-delta').EdgeOutcome };
    }
    interface Error { message: string; requestId?: string }
    // interface PageData {}
    // interface Platform {}
  }
}

export {};
