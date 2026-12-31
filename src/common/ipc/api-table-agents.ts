// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles' members of window.api, a part of API_TABLE (api-table.ts).
// Their handlers are in src/main/agents/ipc.ts, their types in agents-api.d.ts.

export const AGENTS_TABLE = {
  getAgentProfiles: { kind: 'invoke', channel: 'get-agent-profiles', args: [] },
  getAgentProfile: { kind: 'invoke', channel: 'get-agent-profile', args: ['id'] },
  createAgentProfile: { kind: 'invoke', channel: 'create-agent-profile', args: ['draft'] },
  updateAgentProfile: { kind: 'invoke', channel: 'update-agent-profile', args: ['id', 'change'] },
  approveAgentProfile: { kind: 'invoke', channel: 'approve-agent-profile', args: ['id'] },
  duplicateAgentProfile: { kind: 'invoke', channel: 'duplicate-agent-profile', args: ['id'] },
  setAgentProfileStatus: { kind: 'invoke', channel: 'set-agent-profile-status', args: ['id', 'status'] },
  moveAgentProfile: { kind: 'invoke', channel: 'move-agent-profile', args: ['id', 'toIndex'] },
  deleteAgentProfile: { kind: 'invoke', channel: 'delete-agent-profile', args: ['id'] },
  getAgentRevisions: { kind: 'invoke', channel: 'get-agent-revisions', args: ['id'] },
  restoreAgentRevision: { kind: 'invoke', channel: 'restore-agent-revision', args: ['id', 'revision'] },
  getAgentSessions: { kind: 'invoke', channel: 'get-agent-sessions', args: ['id', 'offset'] },
  getAgentTemplates: { kind: 'invoke', channel: 'get-agent-templates', args: [] },
  getAgentDefaults: { kind: 'invoke', channel: 'get-agent-defaults', args: ['projectId'] },
  setAgentDefault: { kind: 'invoke', channel: 'set-agent-default', args: ['scope', 'scopeId', 'profileId'] },
  onAgentProfilesChanged: { kind: 'on', channel: 'agent-profiles-changed', args: ['profileId'] },
} as const;
