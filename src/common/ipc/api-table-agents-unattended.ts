// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api of the unattended work, a part of AGENTS_TABLE (api-table-agents.ts). Their handlers are in
// src/main/agents/unattended-ipc.ts, their types in agents-unattended-api.d.ts.

export const AGENTS_UNATTENDED_TABLE = {
  getUnattendedSettings: { kind: 'invoke', channel: 'get-unattended-settings', args: [] },
  saveUnattendedSettings: { kind: 'invoke', channel: 'save-unattended-settings', args: ['change'] },
  getAgentUsage: { kind: 'invoke', channel: 'get-agent-usage', args: ['id'] },
  setAgentWeeklyLimit: { kind: 'invoke', channel: 'set-agent-weekly-limit', args: ['id', 'tokens'] },
  getUnattendedState: { kind: 'invoke', channel: 'get-unattended-state', args: [] },
  cancelSessionWait: { kind: 'invoke', channel: 'cancel-session-wait', args: ['id'] },
  getContinueAt: { kind: 'invoke', channel: 'get-continue-at', args: ['sessionId'] },
  continueAtReset: { kind: 'invoke', channel: 'continue-at-reset', args: ['sessionId'] },
  getHandOverChoices: { kind: 'invoke', channel: 'get-hand-over-choices', args: ['projectId'] },
  handOverTonight: { kind: 'invoke', channel: 'hand-over-tonight', args: ['request'] },
  changeNightItem: { kind: 'invoke', channel: 'change-night-item', args: ['id', 'change'] },
  cancelNightItem: { kind: 'invoke', channel: 'cancel-night-item', args: ['id'] },
  sendBackPullRequest: { kind: 'invoke', channel: 'send-back-pull-request', args: ['sessionId', 'url'] },
  getMorningSummary: { kind: 'invoke', channel: 'get-morning-summary', args: [] },
  onUnattendedChanged: { kind: 'on', channel: 'unattended-changed', args: [] },
} as const;
