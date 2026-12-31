// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask of the work that goes on with nobody there (src/main/agents/unattended-ipc.ts answers it):
// the quota reserve and the morning summary, what an agent used, the waits of sessions, the queue of the night.

import type { UnattendedSettings, AgentUsage, HandOverChoices, HandOverRequest, MorningRow, UnattendedState } from '../../../shared/src/remote/dto-agents-unattended';
export type { UnattendedSettings, AgentUsage, WaitView, NightStatus, NightItemView, HandOverChoice, HandOverChoices, HandOverRequest, MorningRow, UnattendedState } from '../../../shared/src/remote/dto-agents-unattended';

import type { AgentFailure } from './agents-api';

export interface AgentUnattendedApi {
  getUnattendedSettings(): Promise<UnattendedSettings>;
  saveUnattendedSettings(change: Partial<UnattendedSettings>): Promise<UnattendedSettings | AgentFailure>;
  getAgentUsage(id: string): Promise<AgentUsage | AgentFailure>;
  setAgentWeeklyLimit(id: string, tokens: number): Promise<{ ok: true } | AgentFailure>;
  getUnattendedState(): Promise<UnattendedState>;
  cancelSessionWait(id: string): Promise<{ ok: true } | AgentFailure>;
  /** When the usage of the session's account is full and when it resets: null when not known. */
  getContinueAt(sessionId: string): Promise<{ resetsAt: number | null; waitId: string | null }>;
  continueAtReset(sessionId: string): Promise<{ ok: true; at: number } | AgentFailure>;
  getHandOverChoices(projectId: string): Promise<HandOverChoices | AgentFailure>;
  handOverTonight(request: HandOverRequest): Promise<{ ok: true; queued: number } | AgentFailure>;
  changeNightItem(id: string, change: { profileId?: string; startAt?: number; until?: number }): Promise<{ ok: true } | AgentFailure>;
  cancelNightItem(id: string): Promise<{ ok: true } | AgentFailure>;
  sendBackPullRequest(sessionId: string, url: string): Promise<{ ok: true } | AgentFailure>;
  getMorningSummary(): Promise<MorningRow[]>;
  onUnattendedChanged(callback: () => void): () => void;
}
