// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Agents tab and the dialogs read and ask of the agent profiles. AgentsApi is part of window.api
// (src/main/agents/ipc.ts answers it); the other interfaces join it with their handlers.

import type { AgentAction, AgentActionDraft, AgentImportableSkill, AgentMemory, AgentMemoryDraft, AgentSkill, AgentSkillDraft } from '../../../shared/src/agent-knowledge';
import type { AgentCli, AgentDraft, AgentProfile, AgentProfileRow, AgentRevision, AgentSessionRow, AgentStatus } from '../../../shared/src/agent-profile';
import type { AgentTemplate } from '../../../shared/src/agent-templates';

export type AgentFailure = { error: string };
export type AgentDone = { ok: true } | AgentFailure;
export type AgentDefaultScope = 'project' | 'track';

/** The default agents of a project: its own, and those of its tracks by their ids. */
export interface AgentDefaults {
  project: string | null;
  tracks: Record<string, string>;
}

export interface AgentsApi {
  /** Active and archived, in the user's order. */
  getAgentProfiles(): Promise<AgentProfileRow[]>;
  getAgentProfile(id: string): Promise<AgentProfile | null>;
  createAgentProfile(draft: AgentDraft & { templateId?: string }): Promise<AgentProfile | AgentFailure>;
  updateAgentProfile(id: string, change: AgentDraft): Promise<AgentProfile | AgentFailure>;
  approveAgentProfile(id: string): Promise<AgentProfile | AgentFailure>;
  duplicateAgentProfile(id: string): Promise<AgentProfile | AgentFailure>;
  setAgentProfileStatus(id: string, status: AgentStatus): Promise<AgentProfile | AgentFailure>;
  /** `toIndex` is the place among the agents of the same status. */
  moveAgentProfile(id: string, toIndex: number): Promise<AgentDone>;
  deleteAgentProfile(id: string): Promise<{ ok: true; pausedSchedules: number } | AgentFailure>;
  /** The latest first. */
  getAgentRevisions(id: string): Promise<AgentRevision[]>;
  restoreAgentRevision(id: string, revision: number): Promise<AgentProfile | AgentFailure>;
  /** A page of its sessions from `offset`, the latest first. */
  getAgentSessions(id: string, offset: number): Promise<{ rows: AgentSessionRow[]; total: number }>;
  getAgentTemplates(): Promise<AgentTemplate[]>;
  getAgentDefaults(projectId: string): Promise<AgentDefaults>;
  setAgentDefault(scope: AgentDefaultScope, scopeId: string, profileId: string | null): Promise<AgentDone>;
  onAgentProfilesChanged(callback: (profileId: string | null) => void): () => void;
}

export interface AgentPreflight {
  ok: boolean;
  cli: AgentCli;
  account: string | null;
  billing: 'subscription' | 'usage' | 'unknown';
  problems: { level: 'stop' | 'warn'; code: string; text: string }[];
  notes: string[];
}

export interface AgentStartRequest {
  profileId: string;
  projectId: string | null;
  projectPath: string;
  cli?: AgentCli;
}

/** @public What a start reads first: joins window.api with the handlers of the launch and of the preflight. */
export interface AgentStartApi {
  getAgentContext(id: string, projectId: string | null): Promise<{ text: string; memoryUsed: number; memoryBudget: number } | AgentFailure>;
  checkAgentStart(request: AgentStartRequest): Promise<AgentPreflight>;
}

/** @public Memory, skills and actions: joins window.api with their handlers. */
export interface AgentKnowledgeApi {
  getAgentMemory(id: string): Promise<{ entries: AgentMemory[]; used: number; budget: number } | AgentFailure>;
  addAgentMemory(id: string, draft: AgentMemoryDraft): Promise<AgentMemory | AgentFailure>;
  changeAgentMemory(entryId: string, change: Partial<AgentMemoryDraft>): Promise<AgentMemory | AgentFailure>;
  decideAgentMemory(entryId: string, accept: boolean): Promise<AgentDone>;
  removeAgentMemory(entryId: string): Promise<AgentDone>;
  getAgentSkills(id: string): Promise<AgentSkill[]>;
  saveAgentSkill(id: string, draft: AgentSkillDraft): Promise<AgentSkill | AgentFailure>;
  decideAgentSkill(skillId: string, accept: boolean): Promise<AgentDone>;
  setAgentSkillOn(skillId: string, on: boolean): Promise<AgentDone>;
  removeAgentSkill(skillId: string): Promise<AgentDone>;
  getImportableSkills(projectId: string | null): Promise<AgentImportableSkill[]>;
  importAgentSkills(id: string, paths: string[]): Promise<{ ok: true; imported: number } | AgentFailure>;
  /** With null, the actions of every agent. */
  getAgentActions(id: string | null): Promise<AgentAction[]>;
  saveAgentAction(id: string, draft: AgentActionDraft): Promise<AgentAction | AgentFailure>;
  removeAgentAction(actionId: string): Promise<AgentDone>;
  moveAgentAction(actionId: string, toIndex: number): Promise<AgentDone>;
}

export interface AgentAskRequest {
  profileId: string;
  question: string;
  selection: string;
  fromSessionId: string | null;
  projectId: string | null;
  mayRead: boolean;
  readOnly: boolean;
  actionId?: string;
}

export interface AgentAskReady {
  /** agentProfileId, agentHow 'asked', runtime, initialPrompt, continueFrom?, agentReadOnly. */
  options: Record<string, unknown>;
  masked: number;
  provider: string;
  fileUsed: boolean;
}

/** @public Asking an agent: joins window.api with its handler. */
export interface AgentAskApi {
  prepareAgentAsk(request: AgentAskRequest): Promise<AgentAskReady | AgentFailure>;
}
