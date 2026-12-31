// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work that goes on with nobody there (the desktop's remote-agents-unattended.ts). A part of contract-agents.ts.

import type { AgentFailure, AgentDone } from './dto-agents-profiles';
import type { UnattendedSettings, AgentUsage, HandOverChoices, HandOverRequest, MorningRow, UnattendedState } from './dto-agents-unattended';

type AgentUnattendedMethods = {
  'cancel-night-item': { params: [p1: string]; result: AgentDone };
  'cancel-session-wait': { params: [p1: string]; result: AgentDone };
  'change-night-item': { params: [p1: string, p2: { profileId?: string; startAt?: number; until?: number }]; result: AgentDone };
  'continue-at-reset': { params: [p1: string]; result: { ok: true; at: number } | AgentFailure };
  'get-agent-usage': { params: [p1: string]; result: AgentUsage | AgentFailure };
  'get-continue-at': { params: [p1: string]; result: { resetsAt: number | null; waitId: string | null } };
  'get-hand-over-choices': { params: [p1: string]; result: HandOverChoices | AgentFailure };
  'get-morning-summary': { params: []; result: MorningRow[] };
  'get-unattended-settings': { params: []; result: UnattendedSettings };
  'get-unattended-state': { params: []; result: UnattendedState };
  'hand-over-tonight': { params: [p1: HandOverRequest]; result: { ok: true; queued: number } | AgentFailure };
  'save-unattended-settings': { params: [p1: Partial<UnattendedSettings>]; result: UnattendedSettings | AgentFailure };
  'send-back-pull-request': { params: [p1: string, p2: string]; result: AgentDone };
  'set-agent-weekly-limit': { params: [p1: string, p2: number]; result: AgentDone };
};

export type { AgentUnattendedMethods };
