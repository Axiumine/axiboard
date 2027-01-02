// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles' members of window.api, a part of API_TABLE (api-table.ts).
// Their handlers are in src/main/agents/ipc*.ts, their types in agents-api.d.ts.

import { AGENTS_CATALOG_TABLE } from './api-table-agents-catalog';

import { AGENTS_LEARN_TABLE } from './api-table-agents-learn';
import { AGENTS_PACKAGE_TABLE } from './api-table-agents-package';

import { AGENTS_UNATTENDED_TABLE } from './api-table-agents-unattended';

import { AGENTS_GUIDE_TABLE } from './api-table-agents-guide';

import { AGENT_TRIALS_TABLE } from './api-table-agents-trials';

import { AGENTS_CHECKS_TABLE } from './api-table-agents-checks';

import { AGENTS_FACTS_TABLE } from './api-table-agents-facts';

import { AGENTS_REVIEW_TABLE } from './api-table-agents-review';

import { AGENTS_SQUADS_TABLE } from './api-table-agents-squads';

import { AGENTS_REPOSITORY_TABLE } from './api-table-agents-repository';

export const AGENTS_TABLE = {
  ...AGENTS_CATALOG_TABLE,
  ...AGENTS_REVIEW_TABLE,
  ...AGENT_TRIALS_TABLE,
  ...AGENTS_FACTS_TABLE,
  ...AGENTS_CHECKS_TABLE,
  ...AGENTS_GUIDE_TABLE,
  ...AGENTS_UNATTENDED_TABLE,
  ...AGENTS_LEARN_TABLE,
  ...AGENTS_PACKAGE_TABLE,
  ...AGENTS_SQUADS_TABLE,
  ...AGENTS_REPOSITORY_TABLE,
  getAgentProfiles: { kind: 'invoke', channel: 'get-agent-profiles', args: [] },
  getAgentProfile: { kind: 'invoke', channel: 'get-agent-profile', args: ['id'] },
  createAgentProfile: { kind: 'invoke', channel: 'create-agent-profile', args: ['draft'] },
  updateAgentProfile: { kind: 'invoke', channel: 'update-agent-profile', args: ['id', 'change'] },
  approveAgentProfile: { kind: 'invoke', channel: 'approve-agent-profile', args: ['id'] },
  duplicateAgentProfile: { kind: 'invoke', channel: 'duplicate-agent-profile', args: ['id'] },
  setAgentProfileStatus: { kind: 'invoke', channel: 'set-agent-profile-status', args: ['id', 'status'] },
  moveAgentProfile: { kind: 'invoke', channel: 'move-agent-profile', args: ['id', 'toIndex'] },
  resetAgentProfile: { kind: 'invoke', channel: 'reset-agent-profile', args: ['id'] },
  deleteAgentProfile: { kind: 'invoke', channel: 'delete-agent-profile', args: ['id'] },
  getAgentRevisions: { kind: 'invoke', channel: 'get-agent-revisions', args: ['id'] },
  restoreAgentRevision: { kind: 'invoke', channel: 'restore-agent-revision', args: ['id', 'revision'] },
  getAgentSessions: { kind: 'invoke', channel: 'get-agent-sessions', args: ['id', 'offset'] },
  getAgentTemplates: { kind: 'invoke', channel: 'get-agent-templates', args: [] },
  getAgentDefaults: { kind: 'invoke', channel: 'get-agent-defaults', args: ['projectId'] },
  setAgentDefault: { kind: 'invoke', channel: 'set-agent-default', args: ['scope', 'scopeId', 'profileId'] },
  getAgentContext: { kind: 'invoke', channel: 'get-agent-context', args: ['id', 'projectId'] },
  checkAgentStart: { kind: 'invoke', channel: 'check-agent-start', args: ['request'] },
  previewAgentAsk: { kind: 'invoke', channel: 'preview-agent-ask', args: ['request'] },
  prepareAgentAsk: { kind: 'invoke', channel: 'prepare-agent-ask', args: ['request'] },
  getAgentAskOrigin: { kind: 'invoke', channel: 'get-agent-ask-origin', args: ['sessionId'] },
  insertAgentAnswer: { kind: 'invoke', channel: 'insert-agent-answer', args: ['sessionId', 'how'] },
  insertAgentRequest: { kind: 'invoke', channel: 'insert-agent-request', args: ['sessionId', 'profileId', 'how'] },
  onAgentProfilesChanged: { kind: 'on', channel: 'agent-profiles-changed', args: ['profileId'] },
  getAgentMemory: { kind: 'invoke', channel: 'get-agent-memory', args: ['id'] },
  addAgentMemory: { kind: 'invoke', channel: 'add-agent-memory', args: ['id', 'draft'] },
  changeAgentMemory: { kind: 'invoke', channel: 'change-agent-memory', args: ['entryId', 'change'] },
  decideAgentMemory: { kind: 'invoke', channel: 'decide-agent-memory', args: ['entryId', 'accept'] },
  removeAgentMemory: { kind: 'invoke', channel: 'remove-agent-memory', args: ['entryId'] },
  getAgentSkills: { kind: 'invoke', channel: 'get-agent-skills', args: ['id'] },
  saveAgentSkill: { kind: 'invoke', channel: 'save-agent-skill', args: ['id', 'draft'] },
  decideAgentSkill: { kind: 'invoke', channel: 'decide-agent-skill', args: ['skillId', 'accept', 'seen'] },
  setAgentSkillOn: { kind: 'invoke', channel: 'set-agent-skill-on', args: ['skillId', 'on'] },
  removeAgentSkill: { kind: 'invoke', channel: 'remove-agent-skill', args: ['skillId'] },
  getImportableSkills: { kind: 'invoke', channel: 'get-importable-skills', args: ['projectId'] },
  importAgentSkills: { kind: 'invoke', channel: 'import-agent-skills', args: ['id', 'paths'] },
  getAgentActions: { kind: 'invoke', channel: 'get-agent-actions', args: ['id'] },
  saveAgentAction: { kind: 'invoke', channel: 'save-agent-action', args: ['id', 'draft'] },
  removeAgentAction: { kind: 'invoke', channel: 'remove-agent-action', args: ['actionId'] },
  moveAgentAction: { kind: 'invoke', channel: 'move-agent-action', args: ['actionId', 'toIndex'] },
  onOpenAgentPage: { kind: 'on', channel: 'open-agent-page', args: ['target'] },
} as const;
