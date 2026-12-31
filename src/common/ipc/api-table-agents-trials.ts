// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the trials of the agents, a part of AGENTS_TABLE (api-table-agents.ts).
// Their handlers are in src/main/agents/trials/ipc.ts, their types in agents-trials-api.d.ts.

export const AGENT_TRIALS_TABLE = {
  getAgentTrials: { kind: 'invoke', channel: 'get-agent-trials', args: ['id'] },
  getAgentTrialFolders: { kind: 'invoke', channel: 'get-agent-trial-folders', args: ['projectId'] },
  saveAgentTrial: { kind: 'invoke', channel: 'save-agent-trial', args: ['id', 'draft'] },
  removeAgentTrial: { kind: 'invoke', channel: 'remove-agent-trial', args: ['caseId'] },
  draftAgentTrial: { kind: 'invoke', channel: 'draft-agent-trial', args: ['request'] },
  planAgentTrials: { kind: 'invoke', channel: 'plan-agent-trials', args: ['id'] },
  startAgentTrials: { kind: 'invoke', channel: 'start-agent-trials', args: ['id'] },
  stopAgentTrials: { kind: 'invoke', channel: 'stop-agent-trials', args: [] },
  decideAgentTrials: { kind: 'invoke', channel: 'decide-agent-trials', args: ['id', 'adopt'] },
  proposeAgentInstructions: { kind: 'invoke', channel: 'propose-agent-instructions', args: ['id', 'instructions'] },
  decideAgentProposal: { kind: 'invoke', channel: 'decide-agent-proposal', args: ['id', 'accept'] },
  planAgentCalibration: { kind: 'invoke', channel: 'plan-agent-calibration', args: ['id', 'projectId', 'folder'] },
  startAgentCalibration: { kind: 'invoke', channel: 'start-agent-calibration', args: ['id', 'projectId', 'folder'] },
  getAgentResults: { kind: 'invoke', channel: 'get-agent-results', args: ['id'] },
} as const;
