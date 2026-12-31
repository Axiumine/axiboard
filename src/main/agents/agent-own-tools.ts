// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tools an agent has of its own, agent_memory and agent_skills, told only to its sessions. They read what is
// in use; what they write is a proposal that waits for the user, offered only where the agent takes them.

import type { AgentMemory, AgentSkill } from '../../../shared/src/agent-knowledge';
import { AGENT_EVIDENCE_MAX, AGENT_EVIDENCE_TEXT_MAX, AGENT_MEMORY_TEXT_MAX, AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX } from '../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { runTool } from '../manage/run-tool';
import type { Asker } from '../merge-queue/session-bridge';
import type { CallOutcome, SessionControl } from '../session-control';
import { refuse } from '../session-control-messages';
import { CHANGES, choice, schema, text, type Tool } from '../tool-schema';
import type { AgentKnowledgeHub } from './knowledge';
import type { AgentStore } from './store';

const NAMES = ['agent_memory', 'agent_skills'];
const MEMORY_READS = ['list'];
const MEMORY_WRITES = ['propose', 'propose_change', 'propose_removal'];
const SKILL_READS = ['list', 'read'];
const SKILL_WRITES = ['propose'];
const WAITS = 'It waits for the user: nothing changes until they accept it.';
const NOTHING_NEW = 'The agent has this already, in use or waiting: nothing was added.';

function memoryTool(proposes: boolean): Tool {
  return {
    name: 'agent_memory',
    description: `What this agent remembers.${proposes ? ' Propose what will matter in later sessions: a short fact, preference or lesson of this project. The user accepts it or not.' : ''}`,
    inputSchema: schema(
      {
        action: choice('What to do.', [...MEMORY_READS, ...(proposes ? MEMORY_WRITES : [])]),
        ...(proposes && {
          text: text('The memory, one line. For propose and propose_change.', { maxLength: AGENT_MEMORY_TEXT_MAX }),
          kind: choice('fact if left out.', ['fact', 'preference', 'lesson']),
          id: text('The memory to change or remove.', { maxLength: 100 }),
          evidence: { type: 'array', description: 'Files and symbols it rests on.', minItems: 0, maxItems: AGENT_EVIDENCE_MAX, items: { type: 'string', maxLength: AGENT_EVIDENCE_TEXT_MAX } },
        }),
      },
      ['action'],
    ),
    annotations: CHANGES,
  };
}

function skillsTool(proposes: boolean): Tool {
  return {
    name: 'agent_skills',
    description: `The skills of this agent.${proposes ? ' Propose a new one, or a change that adds what was missing: the whole new text. The user accepts it or not.' : ''}`,
    inputSchema: schema(
      {
        action: choice('What to do.', [...SKILL_READS, ...(proposes ? SKILL_WRITES : [])]),
        name: text('The skill, for read and propose.', { maxLength: AGENT_SKILL_NAME_MAX }),
        ...(proposes && {
          description: text('When to use it, one line.', { maxLength: AGENT_SKILL_DESCRIPTION_MAX }),
          body: text('Its whole text, in Markdown.', { maxLength: AGENT_SKILL_BODY_MAX }),
        }),
      },
      ['action'],
    ),
    annotations: CHANGES,
  };
}

export interface AgentOwnToolsDeps {
  /** The agents of the app: null until they are made. */
  agents: () => { store: Pick<AgentStore, 'get' | 'list' | 'links'>; knowledge: AgentKnowledgeHub } | null;
  /** The project a session is in now. */
  projectOf: (sessionId: string) => string | null;
  log: { error(...args: unknown[]): void };
}

interface Caller {
  profile: AgentProfile;
  knowledge: AgentKnowledgeHub;
  sessionId: string;
  /** Asked only by what needs it: it may refuse a session that is in no project. */
  projectId: () => string | null;
}

function callerOf(deps: AgentOwnToolsDeps, sessionId: string): Caller | null {
  const agents = deps.agents();
  const link = agents?.store.links.linkOf(sessionId);
  const profile = link ? agents?.store.get(link.profileId) : null;
  return agents && link && profile ? { profile, knowledge: agents.knowledge, sessionId, projectId: () => deps.projectOf(sessionId) ?? link.projectId } : null;
}

interface MemoryArgs {
  action: string;
  text?: string;
  kind?: string;
  id?: string;
  evidence?: string[];
}

const scopeOf = ({ projectId, repository }: AgentMemory): string => {
  if (repository !== null) return 'this repository';
  return projectId === null ? 'everywhere' : 'this project';
};
const shownMemory = (entry: AgentMemory): object => ({ id: entry.id, kind: entry.kind, text: entry.text, scope: scopeOf(entry), ...(entry.pinned && { pinned: true }) });

function memory({ profile, knowledge, sessionId, projectId: projectOfCaller }: Caller, { action, text: said, kind, id, evidence }: MemoryArgs): unknown {
  const projectId = projectOfCaller();
  if (action === 'list') return { memories: knowledge.memory(profile.id, projectId).map(shownMemory) };
  // What a session writes stays in its project.
  if (projectId === null) refuse('This session is in no project, so it cannot propose a memory.');
  const from = { profileId: profile.id, projectId, sessionId };
  const { memories } = knowledge;
  const target = (): string => id ?? refuse('Give the id of the memory, as list shows it.');
  const made = knowledge.propose(from, 'memory', () => {
    if (action === 'propose') return memories.propose(from, { text: said, kind, evidence });
    if (action === 'propose_change') return memories.proposeChange(from, target(), { text: said, kind, evidence });
    return memories.proposeRemoval(from, target());
  });
  return { status: made ? WAITS : NOTHING_NEW };
}

/** The files a skill brings, by their names, and the folder they are in. */
const filesOf = (folder: string | null, { name, files }: AgentSkill): object => ({ files: files.map(({ path }) => path), ...(folder && { folder: `${folder}/skills/${name}` }) });

interface SkillArgs {
  action: string;
  name?: string;
  description?: string;
  body?: string;
}

function skills({ profile, knowledge, sessionId }: Caller, { action, name, description, body }: SkillArgs): unknown {
  const inUse = knowledge.skills(profile.id);
  if (action === 'list') return { skills: inUse.map((skill) => ({ name: skill.name, description: skill.description })) };
  if (action === 'read') {
    const skill = inUse.find((one) => one.name === name) ?? refuse('This agent has no skill with this name. list shows those it has.');
    knowledge.skillBook.noteRead(skill.id);
    return { name: skill.name, description: skill.description, body: skill.body, ...(skill.files.length > 0 && filesOf(knowledge.skillFolder(profile), skill)) };
  }
  const made = knowledge.propose({ profileId: profile.id, sessionId }, 'skills', () => knowledge.skillBook.propose(profile.id, sessionId, { name, description, body }));
  return { status: made ? WAITS : NOTHING_NEW };
}

class AgentOwnTools {
  readonly #deps: AgentOwnToolsDeps;

  constructor(deps: AgentOwnToolsDeps) {
    this.#deps = deps;
  }

  /**
   * The tools for who asks. A connection that serves a whole folder (OpenCode's) does not say which session calls:
   * there they are listed once the user has an agent, and a call from a session of none is refused.
   */
  toolsFor({ callerId }: Asker): Tool[] {
    let proposes: boolean;
    if (callerId === null) {
      const all = this.#deps.agents()?.store.list() ?? [];
      if (all.length === 0) return [];
      proposes = all.some((profile) => profile.proposes);
    } else {
      const caller = callerOf(this.#deps, callerId);
      if (!caller) return [];
      proposes = caller.profile.proposes;
    }
    return [memoryTool(proposes), skillsTool(proposes)];
  }

  call(callerId: string, name: string, args: unknown): Promise<CallOutcome> {
    const caller = callerOf(this.#deps, callerId);
    if (!caller) return Promise.resolve({ ok: false, error: 'Only a session of an Axiboard agent has this tool.' });
    const { proposes } = caller.profile;
    const tool = name === 'agent_memory' ? memoryTool(proposes) : skillsTool(proposes);
    const run = name === 'agent_memory' ? (checked: MemoryArgs) => memory(caller, checked) : (checked: SkillArgs) => skills(caller, checked);
    // Never the arguments: they are what the session wrote.
    return runTool({ tool, args, run }, (err) => this.#deps.log.error(`[agents] ${name} failed`, err));
  }
}

/** The sessions' core with the tools an agent has of its own. */
export function withAgentOwnTools<Core extends SessionControl & { toolsFor(asker: Asker): Promise<Tool[]> }>(control: Core, deps: AgentOwnToolsDeps): Core {
  const own = new AgentOwnTools(deps);
  // Over the core itself, as the screen's tools are (screen/screen-tools.ts).
  return Object.assign(Object.create(control) as Core, {
    async call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
      if (!NAMES.includes(name)) return control.call(callerId, name, args, context);
      const caller = control.checkCaller(callerId);
      return caller.ok ? own.call(caller.callerId, name, args) : caller;
    },
    async toolsFor(asker: Asker): Promise<Tool[]> {
      return [...(await control.toolsFor(asker)), ...own.toolsFor(asker)];
    },
  });
}
