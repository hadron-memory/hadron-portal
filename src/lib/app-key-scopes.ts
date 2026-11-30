/**
 * The App key scopes the portal offers, in the order the pickers list them.
 *
 * This MIRRORS the server's closed list (`APP_KEY_SCOPES`, hadron-server#5411;
 * hrn:node:hadronmemory.com:specs:cor:aut:010:03, with `grant:read` from
 * hrn:node:hadronmemory.com:specs:cor:acl:140:02) and decides nothing: the
 * server stays the authority and refuses an unknown scope whatever the client
 * sends. It must never gain or drop a member on its own; change it only when
 * the server's list changes. (#2750)
 */
export const APP_KEY_SCOPES = ['attention:deliver', 'host:operate', 'grant:read'] as const;
export type AppKeyScope = (typeof APP_KEY_SCOPES)[number];
