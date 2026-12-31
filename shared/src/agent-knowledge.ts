// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent knows and can do beside its instructions: its memory, its skills and its actions, with their limits.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

type AgentMemoryKind = 'fact' | 'preference' | 'lesson';

interface AgentMemory {
  id: string;
  profileId: string;
  /** null = everywhere. */
  projectId: string | null;
  kind: AgentMemoryKind;
  text: string;
  state: 'proposed' | 'active';
  /** The entry a proposal changes or removes. */
  replaces: string | null;
  removes: boolean;
  pinned: boolean;
  by: 'user' | 'session' | 'learn';
  sourceSessionId: string | null;
  evidence: string[];
  stale: boolean;
  createdAt: string;
  updatedAt: string;
}
/** What the user writes of an entry. */
type AgentMemoryDraft = Pick<AgentMemory, 'text'> & Partial<Pick<AgentMemory, 'kind' | 'projectId' | 'pinned'>>;

interface AgentSkill {
  id: string;
  profileId: string;
  name: string;
  description: string;
  body: string;
  on: boolean;
  approvedHash: string;
  proposal: { name: string; description: string; body: string; sourceSessionId: string | null; at: string } | null;
  used: number;
  lastUsedAt: string | null;
  source: string;
  /** What the check of its text, and of the change that waits, found to look at before approving it. */
  warnings: string[];
  createdAt: string;
  updatedAt: string;
}
/** What the user writes of a skill; with an id it changes that one. */
type AgentSkillDraft = Pick<AgentSkill, 'name' | 'description' | 'body'> & { id?: string };
/** A skill found on the computer that an agent can copy. */
interface AgentImportableSkill {
  path: string;
  name: string;
  description: string;
  source: string;
  warnings: string[];
}

interface AgentAction {
  id: string;
  profileId: string;
  name: string;
  prompt: string;
  opens: 'ask' | 'session';
  shortcut: string;
  sortOrder: number;
}
/** What the user writes of an action; with an id it changes that one. */
type AgentActionDraft = Pick<AgentAction, 'name' | 'prompt'> & Partial<Pick<AgentAction, 'opens' | 'shortcut'>> & { id?: string };

/** The longest entry of the memory, and all of it that goes in a session's context, in characters. */
const AGENT_MEMORY_TEXT_MAX = 500;
const AGENT_MEMORY_BUDGET = 6000;
/** The proposals an agent may have waiting. */
const AGENT_PROPOSALS_MAX = 20;
const AGENT_SKILL_NAME_MAX = 64;
const AGENT_SKILL_DESCRIPTION_MAX = 1024;
const AGENT_SKILL_BODY_MAX = 60_000;
const AGENT_ACTION_PROMPT_MAX = 8000;
/** What an action's prompt may leave to be filled. */
const AGENT_PLACEHOLDERS: readonly string[] = ['{{selection}}', '{{project}}', '{{branch}}'];

/** What fills the placeholders of an action's prompt. */
interface AgentPromptValues {
  selection?: string;
  project?: string;
  branch?: string;
}

/** The prompt of an action with its placeholders filled, in one pass: a text that is put in is not read again. One with no value is left empty. */
const fillAgentPrompt = (prompt: string, values: AgentPromptValues): string => prompt.replace(/\{\{(selection|project|branch)\}\}/g, (_whole, name: keyof AgentPromptValues) => values[name] ?? '');

/** A skill's name is in kebab-case. */
const isAgentSkillName = (name: string): boolean => name.length <= AGENT_SKILL_NAME_MAX && name.split('-').every((part) => /^[a-z0-9]+$/.test(part));

export type { AgentMemoryKind, AgentMemory, AgentMemoryDraft, AgentSkill, AgentSkillDraft, AgentImportableSkill, AgentAction, AgentActionDraft, AgentPromptValues };

export { AGENT_MEMORY_TEXT_MAX, AGENT_MEMORY_BUDGET, AGENT_PROPOSALS_MAX, isAgentSkillName, AGENT_SKILL_NAME_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_BODY_MAX, AGENT_ACTION_PROMPT_MAX, AGENT_PLACEHOLDERS, fillAgentPrompt };
