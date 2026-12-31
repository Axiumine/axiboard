// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_agent: a session makes an agent, or changes its name, role or instructions. The user reads all of it and says
// yes at the computer first, also when the agent is the session's own; no phone is asked. Permissions, accounts, tools
// and CLI are never a session's to set: the tool has no argument for them.

import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX, readAgentDraft, type AgentDraft, type AgentProfile, type AgentToolGroup } from '../../../shared/src/agent-profile';
import { TOOL_GROUPS } from '../../common/agent-tool-groups';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { messageOf } from '../../common/unknown-values';
import { quoted, visible } from '../manage/confirm-text';
import type { Confirmations, Outcome } from '../manage/confirmations';
import { refuse } from '../session-control-messages';
import { CHANGES, schema, text, type Tool } from '../tool-schema';
import { lineDiff } from './agent-diff';
import type { AgentProfiles } from './service';

export const UPDATE_TOOL: Tool = {
  name: 'update_agent',
  description: "Create one of the user's agents, or change its name, role or instructions. The user reads it all and says yes at the computer first (waits up to 9.5 minutes); without a yes nothing is done. Never permissions, account, tools or CLI.",
  inputSchema: schema({
    agent: text('Slug of the one to change; leave out to create.', { minLength: 0, maxLength: 80 }),
    name: text('Name.', { minLength: 1, maxLength: AGENT_NAME_MAX }),
    role: text('One line: what it is for.', { minLength: 0, maxLength: AGENT_ROLE_MAX }),
    instructions: text('All of them: they replace the old ones.', { minLength: 0, maxLength: AGENT_INSTRUCTIONS_MAX }),
  }),
  annotations: CHANGES,
};

const NO_WINDOW = 'An agent is made or changed only with a yes of the user at the computer, and Axiboard has no window there now (a phone cannot say it). Ask the user to open Axiboard on the computer.';
const ONE_OPEN = 'A question of yours already waits for the user: call again once it is answered.';
const CHANGED = 'The agent changed after the user was asked, so nothing was done. Call again to show the user what it is now.';
const NOT_DONE: Record<Exclude<Outcome, 'yes'>, string> = {
  no: 'The user said no, so nothing was done.',
  timeout: 'The user did not say yes at the computer in time (a phone cannot say it), so nothing was done.',
  cancelled: 'The call was cancelled, so nothing was done.',
  closed: 'The question was closed without an answer, so nothing was done.',
};

export interface AgentUpdatesDeps {
  agents: () => Pick<AgentProfiles, 'createBySession' | 'update'> & { store: Pick<AgentProfiles['store'], 'list'>; trials: Pick<AgentProfiles['trials'], 'overview' | 'propose'> };
  confirmations: () => Pick<Confirmations, 'request'>;
  /** Whether there is a window on the computer to ask in. */
  hasWindow: () => boolean;
  /** The name of the session that asks. */
  nameOf: (sessionId: string) => string;
  /** The agent of a session, or null. */
  agentOf: (sessionId: string) => string | null;
  /** The parts of Axiboard the session may use; null for all. An agent it makes gets no more. */
  limitOf: (sessionId: string) => AgentToolGroup[] | null;
  /** Why the session may not use the tools any more, or null. */
  gone: (sessionId: string) => string | null;
}

function draftOf({ name, role, instructions }: Record<string, unknown>): AgentDraft {
  try {
    return readAgentDraft({ name, role, instructions });
  } catch (err) {
    return refuse(`${messageOf(err)}.`);
  }
}

const textOf = ({ name, role, instructions }: AgentProfile): string => JSON.stringify([name, role, instructions]);

function changesOf(before: AgentProfile, draft: AgentDraft): ConfirmationDetail[] {
  const line = (label: string, old: string, next: string | undefined): ConfirmationDetail[] => (next === undefined || next === old ? [] : [{ label, value: `${quoted(old)} becomes ${quoted(next)}` }]);
  const instructions = draft.instructions === undefined || draft.instructions === before.instructions ? [] : [{ label: 'Instructions (- taken out, + added)', value: visible(lineDiff(before.instructions, draft.instructions)) }];
  return [...line('Name', before.name, draft.name), ...line('What it is for', before.role, draft.role), ...instructions];
}

function newAgentDetails(draft: AgentDraft, limit: AgentToolGroup[] | null): ConfirmationDetail[] {
  const groups = limit === null ? 'all' : limit.map((group) => TOOL_GROUPS[group].label).join(', ') || 'none';
  return [
    { label: 'Name', value: quoted(String(draft.name)) },
    { label: 'What it is for', value: quoted(draft.role ?? '') },
    { label: 'Instructions', value: visible(draft.instructions || '(none)') },
    { label: 'Also', value: `It runs on your usual CLI, with the permissions of the folder. Axiboard tools: ${groups}. Other sessions can ask it.` },
  ];
}

const WAITS = 'It has trial cases: the new instructions wait on its Instructions tab, and are not used until you accept them there. You can try them first.';

const answerOf = ({ slug, name, revision }: AgentProfile) => ({ agent: slug, name, revision });

export class AgentUpdates {
  readonly #deps: AgentUpdatesDeps;

  constructor(deps: AgentUpdatesDeps) {
    this.#deps = deps;
  }

  async call(callerId: string, args: Record<string, unknown>, signal: AbortSignal) {
    if (!this.#deps.hasWindow()) refuse(NO_WINDOW);
    const draft = draftOf(args);
    return typeof args.agent === 'string' && args.agent ? this.#change(callerId, args.agent, draft, signal) : this.#create(callerId, draft, signal);
  }

  async #create(callerId: string, draft: AgentDraft, signal: AbortSignal) {
    if (draft.name === undefined) refuse('A new agent needs "name".');
    const limit = this.#deps.limitOf(callerId);
    await this.#ask(callerId, `Create the agent ${quoted(draft.name)}`, newAgentDetails(draft, limit), signal);
    return { ...answerOf(this.#deps.agents().createBySession(draft, limit)), created: true };
  }

  async #change(callerId: string, slug: string, draft: AgentDraft, signal: AbortSignal) {
    const find = (): AgentProfile | undefined =>
      this.#deps
        .agents()
        .store.list()
        .find((one) => one.slug === slug);
    const before = find() ?? refuse(`There is no agent "${slug}". list_agents lists those sessions may call.`);
    const details = changesOf(before, draft);
    if (!details.length) refuse('Nothing to change: give a "name", "role" or "instructions" that differ.');
    const own = this.#deps.agentOf(callerId) === before.id ? ', the agent of this session' : '';
    const kept = { label: 'Stays', value: 'Its permissions, account, tools and CLI do not change.' };
    const { instructions, ...rest } = draft;
    const proposed = this.#toTry(before, instructions);
    const waits = proposed === null ? [] : [{ label: 'The instructions wait', value: WAITS }];
    await this.#ask(callerId, `Change the agent ${quoted(before.name)}${own}`, [...details, ...waits, kept], signal);
    const now = find();
    if (!now || textOf(now) !== textOf(before)) refuse(CHANGED);
    if (proposed === null) return { ...answerOf(this.#deps.agents().update(before.id, draft, 'session')), created: false };
    return this.#propose(callerId, before, rest, proposed);
  }

  /** New instructions of an agent that can be tried do not take the place of the old ones by themselves; else null. */
  #toTry(before: AgentProfile, instructions: string | undefined): string | null {
    if (instructions === undefined || instructions === before.instructions) return null;
    return this.#deps.agents().trials.overview(before.id).cases.length > 0 ? instructions : null;
  }

  /** The name and the role change now, the instructions wait for the user. */
  #propose(callerId: string, before: AgentProfile, rest: AgentDraft, instructions: string) {
    const agents = this.#deps.agents();
    const isRenamed = (rest.name ?? before.name) !== before.name || (rest.role ?? before.role) !== before.role;
    const agent = isRenamed ? agents.update(before.id, rest, 'session') : before;
    agents.trials.propose(before.id, instructions, { by: 'session', sourceSessionId: callerId });
    return { ...answerOf(agent), created: false, instructions: 'They wait as a proposal: the user accepts or discards them in Axiboard.' };
  }

  /** Goes on only on a yes, and only while the session may still use the tools. */
  async #ask(callerId: string, title: string, details: ConfirmationDetail[], signal: AbortSignal): Promise<void> {
    const question = { sessionId: callerId, from: quoted(this.#deps.nameOf(callerId)), tool: UPDATE_TOOL.name, title, details, where: 'computer' as const };
    const asked = this.#deps.confirmations().request(question, { signal }) ?? refuse(ONE_OPEN);
    const outcome = await asked.answer;
    if (outcome !== 'yes') refuse(NOT_DONE[outcome]);
    const why = this.#deps.gone(callerId);
    if (why !== null) refuse(why);
  }
}
