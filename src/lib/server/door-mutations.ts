/** portal#2979: each door's successor and the old mutation it falls back to. */
import {
  CLONE_AGENT_MUTATION, CLONE_AGENT_WITH_REPORT_MUTATION,
  CREATE_AGENT_ORG_GRANT_MUTATION, CREATE_AGENT_ORG_GRANT_WITH_REPORT_MUTATION,
  CREATE_APP_MUTATION, CREATE_APP_WITH_REPORT_MUTATION,
  CREATE_PERSONAL_APP_MUTATION, CREATE_PERSONAL_APP_WITH_REPORT_MUTATION,
  PUBLISH_AGENT_IMPORT_MUTATION, PUBLISH_AGENT_IMPORT_WITH_REPORT_MUTATION,
} from '$lib/server/queries';

const door = (field: string, entity: string, document: string, oldDocument: string) => ({
  successor: { field: `${field}WithGrantReport`, entity, document },
  old: { field, document: oldDocument },
});

// Functions, so a test that mocks queries.ts is not forced to provide every document at import.
export const createAppDoor = () => door('createApp', 'app', CREATE_APP_WITH_REPORT_MUTATION, CREATE_APP_MUTATION);
export const createPersonalAppDoor = () => door('createApp', 'app', CREATE_PERSONAL_APP_WITH_REPORT_MUTATION, CREATE_PERSONAL_APP_MUTATION);
export const cloneAgentDoor = () => door('cloneAgent', 'agent', CLONE_AGENT_WITH_REPORT_MUTATION, CLONE_AGENT_MUTATION);
export const subscribeDoor = () => door('createAgentOrgGrant', 'agentOrgGrant', CREATE_AGENT_ORG_GRANT_WITH_REPORT_MUTATION, CREATE_AGENT_ORG_GRANT_MUTATION);
export const bundleDoor = () => door('publishAgentImport', 'agentImport', PUBLISH_AGENT_IMPORT_WITH_REPORT_MUTATION, PUBLISH_AGENT_IMPORT_MUTATION);
