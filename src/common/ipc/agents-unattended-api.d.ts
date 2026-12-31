// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the windows ask of the work that goes on with nobody there (src/main/agents/unattended-ipc.ts answers it):
// the quota reserve and the morning summary, what an agent used, the waits of sessions, the queue of the night.

import type { AgentFailure } from './agents-api';

export interface UnattendedSettings {
  /** Percent of the usage at which automatic work stops, outside the night and in it; 0 for no reserve. */
  reserveDay: number;
  reserveNight: number;
  /** "HH:MM", when the night begins and ends. */
  nightFrom: string;
  nightTo: string;
  /** What automatic work does when the usage cannot be read. */
  unread: 'start' | 'hold';
  /** "HH:MM" of the morning summary; '' for none. */
  morningAt: string;
}

export interface AgentUsage {
  /** Input, output and cache writes since Monday; cache reads are not counted. */
  tokens: number;
  /** At API prices; null when no price is known. */
  costUsd: number | null;
  /** Some answers have no known price. */
  isPartial: boolean;
  sessions: number;
  /** The most tokens a week; 0 for no limit. */
  weeklyTokens: number;
}

export interface WaitView {
  id: string;
  sessionId: string;
  session: string;
  /** What it waits for, in words. */
  text: string;
  kind: 'time' | 'session' | 'ci' | 'file' | 'continue';
  createdAt: number;
  expiresAt: number;
}

export type NightStatus = 'queued' | 'running' | 'review' | 'failed' | 'missed' | 'cancelled';

export interface NightItemView {
  id: string;
  projectId: string;
  project: string;
  text: string;
  profileId: string;
  agent: string;
  startAt: number;
  until: number;
  parallel: number;
  status: NightStatus;
  sessionId: string | null;
  branch: string | null;
  /** Why it has not started, or what it does now. */
  detail: string;
}

/** An open todo or plan item that can be handed over. */
export interface HandOverChoice {
  kind: 'todo' | 'item';
  id: string;
  text: string;
  /** The phase of an item. */
  phase: string | null;
  /** Why it cannot be chosen, or ''. */
  taken: string;
}

/** What a project can hand over, and the repositories it can be worked on in. */
export interface HandOverChoices {
  entries: HandOverChoice[];
  repositories: { path: string; name: string }[];
}

export interface HandOverRequest {
  projectId: string;
  /** The repository of the worktrees; the first of the project when left out. */
  repository?: string;
  entryIds: string[];
  profileId: string;
  startAt: number;
  until: number;
  parallel: number;
}

export interface MorningRow {
  kind: 'done' | 'stopped' | 'review';
  text: string;
  sessionId: string | null;
}

export interface UnattendedState {
  waits: WaitView[];
  night: NightItemView[];
}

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
