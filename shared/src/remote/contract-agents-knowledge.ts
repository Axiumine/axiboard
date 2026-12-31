// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Their memory, skills and actions, and the facts about them (the desktop's remote-agents-knowledge.ts). A part of contract-agents.ts.

import type { SignalKind } from '../activity-types';
import type { AgentAction, AgentActionDraft, AgentImportableSkill, AgentMemory, AgentMemoryDraft, AgentSkill, AgentSkillDraft } from '../agent-knowledge';
import type { AgentFailure, AgentDone } from './dto-agents-profiles';
import type { AgentRepository, AgentMemoryMove, AgentLearning, AgentInvalidReference } from './dto-agents-knowledge';

type AgentKnowledgeMethods = {
  'add-agent-memory': { params: [p1: string, p2: AgentMemoryDraft]; result: AgentMemory | AgentFailure };
  'change-agent-memory': { params: [p1: string, p2: Partial<AgentMemoryDraft>]; result: AgentMemory | AgentFailure };
  'check-agent-memory': { params: [p1: string]; result: { changed: number } | AgentFailure };
  'decide-agent-memory': { params: [p1: string, p2: boolean]; result: AgentDone };
  'decide-agent-skill': { params: [p1: string, p2: boolean, p3: Pick<AgentSkill, 'name' | 'description' | 'body'> & { filesHash?: string }]; result: AgentDone };
  'get-agent-actions': { params: [p1: string | null]; result: AgentAction[] };
  'get-agent-learnings': { params: [p1: string]; result: AgentLearning[] | AgentFailure };
  'get-agent-memory': { params: [p1: string]; result: { entries: AgentMemory[]; used: number; budget: number } | AgentFailure };
  'get-agent-memory-move': { params: [p1: string, p2: string | null]; result: AgentMemoryMove | AgentFailure };
  'get-agent-repositories': { params: []; result: AgentRepository[] };
  'get-agent-skills': { params: [p1: string]; result: AgentSkill[] };
  'get-importable-skills': { params: [p1: string | null]; result: AgentImportableSkill[] };
  'get-invalid-references': { params: [p1: string]; result: AgentInvalidReference[] | AgentFailure };
  'import-agent-skills': { params: [p1: string, p2: string[]]; result: { ok: true; imported: number } | AgentFailure };
  'move-agent-action': { params: [p1: string, p2: number]; result: AgentDone };
  'move-agent-memory': { params: [p1: string, p2: string, p3: string]; result: AgentDone };
  'propose-agent-note': { params: [p1: string, p2: { projectId: string; kind: SignalKind; subject: string }]; result: AgentDone };
  'remove-agent-action': { params: [p1: string]; result: AgentDone };
  'remove-agent-memory': { params: [p1: string]; result: AgentDone };
  'remove-agent-skill': { params: [p1: string]; result: AgentDone };
  'save-agent-action': { params: [p1: string, p2: AgentActionDraft]; result: AgentAction | AgentFailure };
  'save-agent-skill': { params: [p1: string, p2: AgentSkillDraft]; result: AgentSkill | AgentFailure };
  'set-agent-skill-on': { params: [p1: string, p2: boolean]; result: AgentDone };
  'verify-agent-memory': { params: [p1: string, p2: boolean]; result: { ok: true; stale: string } | AgentFailure };
};

export type { AgentKnowledgeMethods };
