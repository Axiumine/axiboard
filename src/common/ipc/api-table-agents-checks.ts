// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api of the checks without a model, a part of AGENTS_TABLE (api-table-agents.ts). Their handlers
// are in src/main/checks (ipc.ts, comments-draft.ts, branch-diff.ts), their types in agents-checks-api.d.ts.

export const AGENTS_CHECKS_TABLE = {
  getBranchReport: { kind: 'invoke', channel: 'get-branch-report', args: ['sessionId', 'repository'] },
  draftBranchFindings: { kind: 'invoke', channel: 'draft-branch-findings', args: ['sessionId', 'how', 'repository'] },
  prepareRedProof: { kind: 'invoke', channel: 'prepare-red-proof', args: ['sessionId', 'repository'] },
  runRedProof: { kind: 'invoke', channel: 'run-red-proof', args: ['sessionId', 'command', 'repository'] },
  cancelRedProof: { kind: 'invoke', channel: 'cancel-red-proof', args: [] },
  getFileSessions: { kind: 'invoke', channel: 'get-file-sessions', args: ['filePath'] },
  getAgentExperience: { kind: 'invoke', channel: 'get-agent-experience', args: ['sessionId'] },
  getFileConflicts: { kind: 'invoke', channel: 'get-file-conflicts', args: [] },
  getDiffCommentSessions: { kind: 'invoke', channel: 'get-diff-comment-sessions', args: ['projectId', 'repo'] },
  draftDiffComments: { kind: 'invoke', channel: 'draft-diff-comments', args: ['sessionId', 'how', 'request'] },
  claimPrompt: { kind: 'invoke', channel: 'claim-prompt', args: ['sessionId', 'seen', 'drop'] },
  getBranchChanges: { kind: 'invoke', channel: 'get-branch-changes', args: ['projectId', 'repo'] },
  getBranchDiff: { kind: 'invoke', channel: 'get-branch-diff', args: ['projectId', 'repo', 'file'] },
} as const;
