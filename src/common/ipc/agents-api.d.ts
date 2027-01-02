// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Agents tab and the dialogs read and ask of the agent profiles. AgentsApi is part of window.api
// (src/main/agents/ipc.ts answers it); the other interfaces join it with their handlers.

import type { AgentAskRequest, AgentAskReady, AgentAskPreviewRequest, AgentAskPreview, AgentAskOrigin, AgentInsertHow } from '../../../shared/src/remote/dto-agents-ask';
export type { AgentAskRequest, AgentAskReady, AgentAskPreviewRequest, AgentAskPreview, AgentAskOrigin, AgentInsertHow } from '../../../shared/src/remote/dto-agents-ask';

import type { AgentFailure, AgentDone, AgentDefaultScope, AgentDefaults, AgentPreflight, AgentStartRequest } from '../../../shared/src/remote/dto-agents-profiles';
export type { AgentFailure, AgentDone, AgentDefaultScope, AgentDefaults, AgentPreflight, AgentStartRequest } from '../../../shared/src/remote/dto-agents-profiles';

import type { AgentReviewApi } from './agents-review-api';
import type { AgentGuideApi } from './agents-guide-api';
import type { AgentAction, AgentActionDraft, AgentImportableSkill, AgentMemory, AgentMemoryDraft, AgentSkill, AgentSkillDraft } from '../../../shared/src/agent-knowledge';
import type { AgentDraft, AgentProfile, AgentProfileRow, AgentRevision, AgentSessionRow, AgentStatus } from '../../../shared/src/agent-profile';
import type { AgentTemplate } from '../../../shared/src/agent-templates';
import type { AgentFactsApi } from './agents-facts-api';
import type { AgentTrialsApi } from './agents-trials-api';
import type { AgentLearnApi } from './agents-learn-api';
import type { AgentPackageApi } from './agents-package-api';
import type { AgentCatalogApi } from './agents-catalog-api';
import type { AgentSquadsApi } from './agents-squads-api';
import type { RepositoryAgentsApi } from './agents-repository-api';

export interface AgentsApi extends AgentCatalogApi, AgentGuideApi, AgentLearnApi, AgentPackageApi, AgentReviewApi, AgentSquadsApi, AgentTrialsApi, RepositoryAgentsApi {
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
  /** As new, its past forgotten: one of the catalog is as the catalog has it. */
  resetAgentProfile(id: string): Promise<AgentProfile | AgentFailure>;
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

/** What a start reads first: getAgentContext is answered by ipc-context.ts, checkAgentStart by ipc-preflight.ts. */
export interface AgentStartApi {
  getAgentContext(id: string, projectId: string | null): Promise<{ text: string; memoryUsed: number; memoryBudget: number } | AgentFailure>;
  checkAgentStart(request: AgentStartRequest): Promise<AgentPreflight | AgentFailure>;
}

/** `filesHash` is of the files the proposal brings; left out or empty when it brings none. */
type SkillWords = Pick<AgentSkill, 'name' | 'description' | 'body'> & { filesHash?: string };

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
