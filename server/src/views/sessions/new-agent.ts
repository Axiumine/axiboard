// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of a new session: which one, what it brings to the form, what the computer says before it starts, and what
// launch-session is told of it. Only what the user changed goes over the agent's own choices.
import { agentLaunchOptions, type AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { AgentPreflight } from '../../../../src/common/ipc/agents-api';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useLoaded } from '../../ui/hooks';
import type { Field, FormValues } from '../../ui/kit';
import { ask, CHANGES } from '../agents/data';
import { cliName, mayStartSessions } from '../agents/model';
import type { Place } from './new-model';

/** The default agent of the track, else of the project, of the place. */
function useDefaultAgent({ projectId, trackId }: Place): string {
  const loaded = useLoaded(
    `agent-default:${projectId ?? ''}:${trackId ?? ''}`,
    async (link) => {
      if (!projectId || !link.has('get-agents')) return '';
      const defaults = await ask(link, 'get-agent-defaults', projectId);
      return (trackId ? defaults.tracks[trackId] : undefined) ?? defaults.project ?? '';
    },
    CHANGES,
  );
  return loaded.data ?? '';
}

export interface AgentChoice {
  readonly field: Field | null;
  readonly agent: AgentProfileRow | undefined;
  /** Why the agent meant cannot be used: the session does not start without it unless the user picks another, or none. */
  readonly problem: string;
}

/** Said of an agent that was asked for and cannot start a session; '' when none was. */
export function unusableAgent(agents: readonly Pick<AgentProfileRow, 'id' | 'name' | 'status' | 'approved'>[], id: string): string {
  if (!id) return '';
  const found = agents.find((one) => one.id === id);
  if (!found) return 'That agent was deleted. Choose another one.';
  if (found.status === 'archived') return `The agent ${found.name} is archived. Restore it, or choose another one.`;
  return found.approved ? '' : `The agent ${found.name} waits for your approval. Read it and approve it on its page first.`;
}

function pickedAgent({ values, focusOn }: { values: FormValues; focusOn: Readonly<Record<string, string>> | undefined }, byDefault: string): string {
  const typed = values['agent'];
  if (typeof typed === 'string') return typed;
  return focusOn?.['agent'] ?? (focusOn?.['planFile'] ? byDefault : '');
}

/**
 * The agent picked: the user's, else the one the view was opened for, else, for a line of the plan or the todos, the
 * default one of the place.
 */
export function useAgentChoice(agents: readonly AgentProfileRow[], picked: { values: FormValues; focusOn: Readonly<Record<string, string>> | undefined }, place: Place): AgentChoice {
  const byDefault = useDefaultAgent(place);
  const usable = agents.filter(mayStartSessions);
  const id = pickedAgent(picked, byDefault);
  const agent = usable.find((one) => one.id === id);
  const problem = unusableAgent(agents, id);
  if (!usable.length) return { field: null, agent, problem };
  const choices = [{ id: '', title: 'No agent' }, ...usable.map((one) => ({ id: one.id, title: one.id === byDefault ? `${one.name} (default agent)` : one.name }))];
  return { field: { kind: 'choice', id: 'agent', label: 'Agent', value: agent?.id ?? '', choices, help: agent?.role || undefined }, agent, problem };
}

/** The folder's defaults with the agent's choices over them, so that the form shows what the session gets. */
export const givenWith = (given: Readonly<Record<string, unknown>>, agent: AgentProfileRow | undefined, runtime: string): Readonly<Record<string, unknown>> => (agent && runtime !== 'terminal' ? { ...given, ...agentLaunchOptions(agent, runtimeCli(runtime, agent)) } : given);

const runtimeCli = (runtime: string, agent: AgentProfileRow): AgentProfileRow['cli'] => (runtime === 'claude' || runtime === 'codex' || runtime === 'opencode' ? runtime : agent.cli);

/** What launch-session is told: the agent, and only the options the user changed. */
export function agentOptions(agentId: string, options: Readonly<Record<string, unknown>>, edited: FormValues): Record<string, unknown> {
  // A permission picked is the mode and the skip flag together.
  const picked = Object.hasOwn(edited, 'permissionMode') ? { ...edited, dangerouslySkipPermissions: true } : edited;
  const changed = Object.fromEntries(Object.entries(options).filter(([key]) => Object.hasOwn(picked, key)));
  return { agentProfileId: agentId, ...changed, ...(Object.keys(changed).length ? { agentOverrides: changed } : {}) };
}

interface Start {
  readonly agent: AgentProfileRow;
  readonly place: Pick<Place, 'projectId' | 'projectPath'>;
  readonly runtime: string;
  readonly account?: unknown;
  /** It is asked to change nothing (Ask an agent). */
  readonly readOnly?: boolean;
}

function check(link: Link, { agent, place, runtime, account, readOnly }: Start): Promise<AgentPreflight> {
  const claudeConfigDir = typeof account === 'string' && account ? account : undefined;
  return ask(link, 'check-agent-start', { profileId: agent.id, projectId: place.projectId ?? null, projectPath: place.projectPath, cli: runtimeCli(runtime, agent), ...(claudeConfigDir ? { claudeConfigDir } : {}), ...(readOnly ? { readOnly } : {}) });
}

const BILLING: Readonly<Record<string, string>> = { subscription: 'uses your subscription', usage: 'billed by use', unknown: '' };

/** The line under the form: who pays, and what stands in the way. */
export function useStartNotes(agent: AgentProfileRow | undefined, place: Place, runtime: string): { text: string; stopped: boolean } {
  const loaded = useLoaded(`check:${agent?.id ?? ''}:${place.projectPath}:${runtime}`, async (link) => (agent && place.projectPath && runtime !== 'terminal' ? check(link, { agent, place, runtime }) : null), CHANGES);
  const found = loaded.data;
  if (!found) return { text: loaded.error ?? '', stopped: !!loaded.error };
  const lines = [[cliName(found.cli), found.account, BILLING[found.billing]].filter(Boolean).join(' · '), ...found.problems.map((problem) => `${problem.level === 'stop' ? 'Cannot start' : 'Note'}: ${problem.text}`), ...found.notes];
  return { text: lines.join('\n'), stopped: !found.ok };
}

/** Asked again at the start, with the account picked: a problem that stops it is said, a warning is asked about. */
export async function mayStart({ link, dialogs }: { link: Link; dialogs: Dialogs }, start: Start): Promise<boolean> {
  try {
    const { ok, problems } = await check(link, start);
    const text = problems.map((problem) => problem.text).join(' ');
    if (!ok) {
      dialogs.notice(text || 'This agent cannot start here', 'error');
      return false;
    }
    return !problems.length || (await dialogs.confirm({ title: 'Start anyway?', text, yes: 'Start' }));
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return false;
  }
}
