// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Agents tab and the dialogs read and ask of the agent profiles. AgentsApi is part of window.api
// (src/main/agents/ipc.ts answers it); the other interfaces join it with their handlers.

import type { AgentReviewApi } from './agents-review-api';
import type { AgentGuideApi } from './agents-guide-api';
import type { AgentAction, AgentActionDraft, AgentImportableSkill, AgentMemory, AgentMemoryDraft, AgentSkill, AgentSkillDraft } from '../../../shared/src/agent-knowledge';
import type { AgentCli, AgentDraft, AgentProfile, AgentProfileRow, AgentRevision, AgentSessionRow, AgentStatus } from '../../../shared/src/agent-profile';
import type { AgentTemplate } from '../../../shared/src/agent-templates';
import type { AgentFactsApi } from './agents-facts-api';
import type { AgentTrialsApi } from './agents-trials-api';
import type { AgentLearnApi } from './agents-learn-api';
import type { AgentPackageApi } from './agents-package-api';

export type AgentFailure = { error: string };
export type AgentDone = { ok: true } | AgentFailure;
export type AgentDefaultScope = 'project' | 'track';

/** The default agents of a project: its own, and those of its tracks by their ids. */
export interface AgentDefaults {
  project: string | null;
  tracks: Record<string, string>;
}

export interface AgentsApi extends AgentGuideApi, AgentLearnApi, AgentPackageApi, AgentReviewApi, AgentTrialsApi {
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
  /** The Claude account picked for this session, which comes before the project's and the agent's. */
  claudeConfigDir?: string;
  /** It is asked to change nothing (Ask an agent). */
  readOnly?: boolean;
}

/** What a start reads first: getAgentContext is answered by ipc-context.ts, checkAgentStart by ipc-preflight.ts. */
export interface AgentStartApi {
  getAgentContext(id: string, projectId: string | null): Promise<{ text: string; memoryUsed: number; memoryBudget: number } | AgentFailure>;
  checkAgentStart(request: AgentStartRequest): Promise<AgentPreflight | AgentFailure>;
}

type SkillWords = Pick<AgentSkill, 'name' | 'description' | 'body'>;

/** Memory, skills and actions (src/main/agents/knowledge-ipc.ts). */
export interface AgentKnowledgeApi extends AgentFactsApi {
  getAgentMemory(id: string): Promise<{ entries: AgentMemory[]; used: number; budget: number } | AgentFailure>;
  addAgentMemory(id: string, draft: AgentMemoryDraft): Promise<AgentMemory | AgentFailure>;
  changeAgentMemory(entryId: string, change: Partial<AgentMemoryDraft>): Promise<AgentMemory | AgentFailure>;
  decideAgentMemory(entryId: string, accept: boolean): Promise<AgentDone>;
  removeAgentMemory(entryId: string): Promise<AgentDone>;
  getAgentSkills(id: string): Promise<AgentSkill[]>;
  saveAgentSkill(id: string, draft: AgentSkillDraft): Promise<AgentSkill | AgentFailure>;
  /** `seen` is the proposal as it was read: another one in its place is refused. */
  decideAgentSkill(skillId: string, accept: boolean, seen: SkillWords): Promise<AgentDone>;
  setAgentSkillOn(skillId: string, on: boolean): Promise<AgentDone>;
  removeAgentSkill(skillId: string): Promise<AgentDone>;
  getImportableSkills(projectId: string | null): Promise<AgentImportableSkill[]>;
  importAgentSkills(id: string, paths: string[]): Promise<{ ok: true; imported: number } | AgentFailure>;
  /** With null, the actions of every agent. */
  getAgentActions(id: string | null): Promise<AgentAction[]>;
  saveAgentAction(id: string, draft: AgentActionDraft): Promise<AgentAction | AgentFailure>;
  removeAgentAction(actionId: string): Promise<AgentDone>;
  moveAgentAction(actionId: string, toIndex: number): Promise<AgentDone>;
  /** A notification about an agent was clicked: its id and the tab to show, as `<id>/<tab>`. */
  onOpenAgentPage(callback: (target: string) => void): () => void;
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

export interface AgentAskPreviewRequest {
  profileId: string;
  selection: string;
  fromSessionId: string | null;
}

export interface AgentAskPreview {
  /** The selection with its secrets masked. */
  selection: string;
  masked: number;
  /** Who gets the text, as the agent's CLI and model say. */
  provider: string;
  /** Who the session it is asked from already uses; null without one. */
  fromProvider: string | null;
  fromTitle: string;
  /** Whether that session has a conversation the agent can read. */
  canRead: boolean;
}

/** Where the answer of a session born from Ask goes back to. */
export interface AgentAskOrigin {
  sessionId: string;
  title: string;
  /** false where the answer can only be copied (OpenCode, a shell). */
  canInsert: boolean;
}

/** 'type': into the terminal, not sent. 'draft': the window puts it in the Chat's box. 'copy': only the text. */
export type AgentInsertHow = 'type' | 'draft' | 'copy';

/** Asking an agent, and what comes back of it (src/main/agents/ask.ts). */
export interface AgentAskApi {
  previewAgentAsk(request: AgentAskPreviewRequest): Promise<AgentAskPreview | AgentFailure>;
  prepareAgentAsk(request: AgentAskRequest): Promise<AgentAskReady | AgentFailure>;
  /** null for a session that was not born from Ask. */
  getAgentAskOrigin(sessionId: string): Promise<AgentAskOrigin | null>;
  /** The last answer of `sessionId`, put in the session it was asked from, or only returned. Never sent. */
  insertAgentAnswer(sessionId: string, how: AgentInsertHow): Promise<{ ok: true; text: string } | AgentFailure>;
  /** The request to consult an agent, put in `sessionId`'s own prompt. Never sent. */
  insertAgentRequest(sessionId: string, profileId: string, how: AgentInsertHow): Promise<{ ok: true; text: string } | AgentFailure>;
}
