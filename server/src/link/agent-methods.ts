// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents' channels of the computer. A phone only reads the agents (the remote API): here, on the user's computer,
// they are made, changed and approved as in the window, through the same handlers (src/main/agents/*ipc*.ts). Their
// types are the desktop's, as for every channel of computer-methods.ts.
import type { ApiTable } from '../../../src/common/ipc/api-table';

export const AGENT_COMPUTER = {
  'get-agent-profiles': true,
  'get-agent-profile': true,
  'create-agent-profile': true,
  'update-agent-profile': true,
  'approve-agent-profile': true,
  'duplicate-agent-profile': true,
  'set-agent-profile-status': true,
  'move-agent-profile': true,
  'reset-agent-profile': true,
  'delete-agent-profile': true,
  'get-agent-revisions': true,
  'restore-agent-revision': true,
  'get-agent-sessions': true,
  'get-agent-templates': true,
  'get-agent-defaults': true,
  'set-agent-default': true,
  'get-agent-tool-sets': true,
  'get-agent-context': true,
  'check-agent-start': true,
  'get-agent-memory': true,
  'add-agent-memory': true,
  'change-agent-memory': true,
  'decide-agent-memory': true,
  'remove-agent-memory': true,
  'get-agent-skills': true,
  'save-agent-skill': true,
  'decide-agent-skill': true,
  'set-agent-skill-on': true,
  'remove-agent-skill': true,
  'get-agent-skill-file': true,
  'get-importable-skills': true,
  'import-agent-skills': true,
  'get-agent-actions': true,
  'save-agent-action': true,
  'remove-agent-action': true,
  'move-agent-action': true,
  'preview-agent-ask': true,
  'prepare-agent-ask': true,
  // Typed into a session's prompt and never sent, by the computer that knows whether the session waits: a phone gets the
  // words alone ('copy').
  'insert-agent-answer': true,
  'insert-agent-request': true,
  'draft-branch-findings': true,
  // The agents and squads that the repositories share (src/main/agents/repository): read, imported and written here alone.
  'get-repository-agents': true,
  'look-at-repository-item': true,
  'import-repository-item': true,
  'preview-repository-write': true,
  'write-repository-files': true,
  'stop-following-repository': true,
} as const satisfies Partial<Record<ApiTable[keyof ApiTable]['channel'], true>>;
