// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api of the checks without a model, a part of AGENTS_TABLE (api-table-agents.ts). Their handlers
// are in src/main/checks/ipc.ts, their types in agents-checks-api.d.ts.

export const AGENTS_CHECKS_TABLE = {
  getBranchReport: { kind: 'invoke', channel: 'get-branch-report', args: ['sessionId'] },
  draftBranchFindings: { kind: 'invoke', channel: 'draft-branch-findings', args: ['sessionId', 'how'] },
  prepareRedProof: { kind: 'invoke', channel: 'prepare-red-proof', args: ['sessionId'] },
  runRedProof: { kind: 'invoke', channel: 'run-red-proof', args: ['sessionId', 'command'] },
  cancelRedProof: { kind: 'invoke', channel: 'cancel-red-proof', args: [] },
  getFileSessions: { kind: 'invoke', channel: 'get-file-sessions', args: ['filePath'] },
  getAgentExperience: { kind: 'invoke', channel: 'get-agent-experience', args: ['sessionId'] },
  getFileConflicts: { kind: 'invoke', channel: 'get-file-conflicts', args: [] },
} as const;
