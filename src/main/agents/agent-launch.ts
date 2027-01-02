// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of a session, at its start (app/open-terminal.ts) and when its id changes. The agent is the one the
// session has, else the one of the session it forks, else the one asked for. Its context goes to a private file, its
// choices over the folder's options (launch-policy.ts), and the session is bound to it once it has started.
//
// `agentLaunches` is the app's, connected by app/agents-wiring.ts as the app starts. Until then, and in a test that
// does not connect it, a launch is as without agents.

import { AGENT_CLIS, AGENT_TOOL_GROUPS, type AgentCli, type AgentHow, type AgentProfile, type AgentSessionLink, type AgentToolGroup } from '../../../shared/src/agent-profile';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { LaunchOptions, LaunchRequest, StartOptions } from '../app/open-terminal-types';
import { agentContext } from './agent-context';
import type { AgentContextFiles } from './agent-files';
import type { AgentKnowledge, AgentStart } from './agent-launch-types';
import { toolLimitOf } from './agent-toolsets';
import { agentPolicy, isReadOnly, starterOf, type Policy, type ScheduleApproval, type Starter } from './launch-policy';
import type { AgentLinks } from './links';

/** What a scheduled task says of its agent. */
export interface ScheduledAgent {
  profileId: string | null;
  approval: ScheduleApproval | null;
  /** The task's own session settings, by CLI. */
  config?: Record<string, unknown>;
}

export interface AgentLaunchDeps {
  profile: (id: string) => AgentProfile | null;
  profiles: () => readonly AgentProfile[];
  links: Pick<AgentLinks, 'linkOf' | 'linkSession' | 'copyLink' | 'moveLink' | 'narrow'>;
  /** undefined: no memory and no skills are kept. */
  knowledge: () => AgentKnowledge | undefined;
  files: AgentContextFiles;
  scheduleOf: (scheduleId: string) => ScheduledAgent | null;
  /** Who started a session, or null. */
  launchedBy: (sessionId: string) => string | null;
  changed: (profileId: string) => void;
  /** A line for the user, in the window. */
  status: (text: string) => void;
  log: { warn(...args: unknown[]): void; error(...args: unknown[]): void };
  now: () => string;
}

/** Why a start of an agent's session must not happen, for one that nobody was asked about (preflight.ts). */
export type StartRefusal = (request: { profileId: string; projectId: string | null; projectPath: string; cli?: AgentCli; bySession: boolean; claudeConfigDir?: string }) => Promise<string | null>;

const DELETED = 'This agent was deleted. Choose another one.';

/** How many sessions back the one that started a session is looked for. */
const MOST_LAUNCHERS = 32;

/** The profile a session can start as, or why it cannot. */
type Usable = { profile: AgentProfile; why?: undefined } | { profile?: undefined; why: string };

function usable(profile: AgentProfile | null): Usable {
  if (!profile) return { why: DELETED };
  if (profile.status === 'archived') return { why: `The agent ${profile.name} is archived. Restore it before you start a session with it.` };
  return profile.approved ? { profile } : { why: `The agent ${profile.name} waits for your approval. Read it and approve it on its page first.` };
}

/** The parts of Axiboard that every one of these limits allows; null for all. */
function narrowest(limits: readonly (readonly AgentToolGroup[] | null)[]): AgentToolGroup[] | null {
  const held = limits.filter((limit) => limit !== null);
  return held.length ? AGENT_TOOL_GROUPS.filter((group) => held.every((limit) => limit.includes(group))) : null;
}

/** The limit of the session that asks for this one: its own, its agent's and those of who started it. */
function limitOfLauncher({ links, profile, launchedBy }: AgentLaunchDeps, from: string | null): AgentToolGroup[] | null {
  if (!from) return null;
  const launchersOf = (sessionId: string): string[] => {
    const chain: string[] = [];
    for (let id = launchedBy(sessionId); id && chain.length < MOST_LAUNCHERS && !chain.includes(id); id = launchedBy(id)) chain.push(id);
    return chain;
  };
  return toolLimitOf(from, { linkOf: (id) => links.linkOf(id), groupsOf: (id) => profile(id)?.toolGroups, launchersOf });
}

/** The agent of a launch: what its conversation has already, and the profile as it is today. */
interface Bound {
  profileId: string;
  /** The session's own link. */
  own: AgentSessionLink | null;
  /** The link of the session it forks, when it has none of its own. */
  source: AgentSessionLink | null;
  /** The link of the session a new one goes on for (Continue in…), when it is of the same agent. */
  continued: AgentSessionLink | null;
  scheduled: ScheduledAgent | null;
}

function boundOf(deps: AgentLaunchDeps, { sessionId }: LaunchRequest, { sessionOptions, startFresh }: StartOptions): Bound | null {
  const own = deps.links.linkOf(sessionId);
  const forkFrom = sessionOptions?.forkFrom;
  const source = !own && forkFrom ? deps.links.linkOf(forkFrom) : null;
  const scheduled = scheduledOf(deps, sessionOptions);
  const held = own ?? source;
  const profileId = held?.profileId ?? askedOf(sessionOptions, startFresh ? scheduled : null);
  if (!profileId) return null;
  return { profileId, own, source, continued: held ? null : continuedOf(deps, sessionOptions, profileId), scheduled };
}

/** Ask also names the session it was asked from, and goes on for none. Another agent is the user's change of role. */
function continuedOf(deps: AgentLaunchDeps, options: StartOptions['sessionOptions'], profileId: string): AgentSessionLink | null {
  const from = options?.agentHow === 'asked' ? undefined : options?.continueFrom;
  const link = typeof from === 'string' && from ? deps.links.linkOf(from) : null;
  return link?.profileId === profileId ? link : null;
}

function scheduledOf(deps: AgentLaunchDeps, options: StartOptions['sessionOptions']): ScheduledAgent | null {
  return options?.scheduleId ? deps.scheduleOf(options.scheduleId) : null;
}

/** The agent a start asks for: the one its options name, else, for a new session, its task's. */
function askedOf(options: StartOptions['sessionOptions'], scheduled: ScheduledAgent | null): string | null {
  const asked: unknown = options?.agentProfileId;
  if (typeof asked === 'string' && asked) return asked;
  return scheduled?.profileId ?? null;
}

function howOf(options: LaunchOptions, { isSession, isScheduled }: Starter): AgentHow {
  if (isSession) return 'called';
  if (isScheduled) return 'scheduled';
  return options.agentHow === 'asked' ? 'asked' : 'started';
}

/** Which session it comes from: the one that started it, or the one the user asked from. */
function cameFrom(options: LaunchOptions, { from }: Starter): string | null {
  // Ask names its session whether or not the agent may read it (agents/ask.ts).
  const asked = options.agentHow === 'asked' ? (options.agentFromSessionId ?? options.forkFrom ?? options.continueFrom) : options.forkFrom;
  return from ?? (typeof asked === 'string' && asked ? asked : null);
}

/** Everything settled about an agent that starts. */
interface Starting {
  request: LaunchRequest;
  start: StartOptions;
  options: LaunchOptions;
  cli: AgentCli;
  starter: Starter;
  bound: Bound;
  projectId: string | null;
}

/** The link to write once the session runs: its own stays, a fork takes its source's choices. */
function linkOfStart(deps: AgentLaunchDeps, { request, options, starter, bound, projectId }: Starting, profile: AgentProfile, policy: Policy): AgentSessionLink {
  const { own, source, continued } = bound;
  if (own) return own;
  const toolLimit = narrowest([profile.toolGroups, limitOfLauncher(deps, starter.from), starter.limit, source?.toolLimit ?? null, continued?.toolLimit ?? null]);
  return {
    sessionId: request.sessionId,
    profileId: profile.id,
    profileName: profile.name,
    revision: source?.revision ?? profile.revision,
    how: howOf(options, starter),
    fromSessionId: cameFrom(options, starter),
    projectId,
    choices: policy.choices,
    toolLimit,
    startedAt: deps.now(),
  };
}

/** The text of the agent, written to the session's file. */
function contextOf(deps: AgentLaunchDeps, { request, cli, projectId }: Starting, profile: AgentProfile, toolLimit: AgentToolGroup[] | null): Pick<AgentStart, 'text' | 'file' | 'pluginDir'> {
  const knowledge = deps.knowledge();
  const skillFolder = knowledge?.skillFolder(profile) ?? null;
  const told = { ...profile, toolGroups: narrowest([profile.toolGroups, toolLimit]) };
  const recent = knowledge?.recent(profile.id, projectId, request.sessionId) ?? [];
  const { text } = agentContext({ profile: told, memory: knowledge?.memory(profile.id, projectId) ?? [], skills: knowledge?.skills(profile.id) ?? [], skillFolder, recent });
  return { text, file: deps.files.write(request.sessionId, text), pluginDir: cli === 'claude' ? skillFolder : null };
}

/**
 * Claude Code keeps the system prompt a conversation began with: one that did not begin with the agent is told to read
 * the file, in a fork's first message or with one that goes to it anyway. The other CLIs are in agent-channel.ts.
 */
function withFileNamed(options: LaunchOptions, cli: AgentCli, start: AgentStart): LaunchOptions {
  const prompt = typeof options.initialPrompt === 'string' ? options.initialPrompt : '';
  if (cli !== 'claude' || start.born || (!prompt && !options.forkFrom)) return options;
  const line = `Read the file ${start.file} and follow it as your role.`;
  return { ...options, initialPrompt: prompt ? `${prompt} ${line}` : line };
}

/** The options and the link of a session that starts as its agent. */
function startAs(deps: AgentLaunchDeps, starting: Starting, profile: AgentProfile): StartOptions {
  const { start, cli, starter, bound } = starting;
  const link = bound.own ?? bound.source;
  const policy = agentPolicy({ options: starting.options, cli, profile, saved: link?.choices ?? null, starter });
  const agentLink = linkOfStart(deps, starting, profile, policy);
  const agentStart: AgentStart = {
    profileId: profile.id,
    slug: profile.slug,
    name: profile.name,
    revision: profile.revision,
    ...contextOf(deps, starting, profile, agentLink.toolLimit),
    readOnly: policy.readOnly,
    born: !!link || (start.startFresh && !starting.options.forkFrom),
  };
  const account = cli === 'claude' && starter.trusted && profile.claudeConfigDir ? { agentClaudeConfigDir: profile.claudeConfigDir } : {};
  return {
    ...start,
    sessionOptions: withFileNamed({ ...policy.options, ...account, agentStart }, cli, agentStart),
    agentLink,
    agentBySession: !starter.trusted,
  };
}

/** A conversation that goes on whose agent cannot be used: it keeps the restrictions it has, and the user is told. */
function withoutAgent(deps: AgentLaunchDeps, starting: Starting, why: string): StartOptions {
  const { request, start, cli, starter, bound } = starting;
  const link = bound.own ?? bound.source;
  deps.log.warn(`[agents] ${request.sessionId} goes on without its agent: ${why}`);
  if (request.event) deps.status(`Resumed without its agent. ${why}`);
  if (!link) return start;
  const { options, readOnly } = agentPolicy({ options: starting.options, cli, profile: null, saved: link.choices, starter });
  // The CLI is held back by its arguments too, which without `agentStart` only this tells them of (harnesses/).
  return { ...start, sessionOptions: { ...options, ...(readOnly && { agentReadOnly: true }) } };
}

/** A session that goes on for another one is held to what that one may use. */
function narrowOwn(deps: AgentLaunchDeps, { request, starter, bound }: Starting): void {
  const limit = bound.own ? limitOfLauncher(deps, starter.from) : null;
  if (bound.own && limit) deps.links.narrow(request.sessionId, narrowest([bound.own.toolLimit, limit]));
}

const cliOf = (value: unknown): AgentCli | undefined => AGENT_CLIS.find((one) => one === value);

/** What a new run of a task chose of its own goes over the agent's, as a choice made in the dialog does. */
function withTaskChoices(options: LaunchOptions, cli: AgentCli, scheduled: ScheduledAgent | null, isNew: boolean): LaunchOptions {
  const own = scheduled?.config?.[cli];
  return isNew && own ? { ...options, agentOverrides: fieldsOf(own) } : options;
}

/** The conversation's CLI, else the one asked for. */
const runningCliOf = ({ cachedSession, sessionOptions }: StartOptions, usual: unknown): AgentCli => cliOf(cachedSession?.runtime || sessionOptions?.runtime || usual) ?? 'claude';

/** Going on for a read-only session of the same agent is read-only too. */
const heldReadOnly = (options: LaunchOptions, continued: AgentSessionLink | null): LaunchOptions => (isReadOnly(continued?.choices?.permissions ?? {}) ? { ...options, agentReadOnly: true } : options);

function startingOf(deps: AgentLaunchDeps, request: LaunchRequest, start: StartOptions, bound: Bound): Starting {
  const asked: LaunchOptions = start.sessionOptions ?? {};
  const main = request.deps;
  const cli = runningCliOf(start, main.DEFAULT_HARNESS);
  const chosen = withTaskChoices(asked, cli, bound.scheduled, start.startFresh);
  const options = heldReadOnly(chosen, bound.continued);
  const projectId = options.projectId || main.getMeta(request.sessionId)?.projectId || null;
  return { request, start, options, cli, starter: starterOf(options, bound.scheduled?.approval ?? null), bound, projectId };
}

function launchWithAgent(deps: AgentLaunchDeps, request: LaunchRequest, start: StartOptions): StartOptions {
  const bound = boundOf(deps, request, start);
  if (!bound) return start;
  const starting = startingOf(deps, request, start, bound);
  const found = usable(deps.profile(bound.profileId));
  narrowOwn(deps, starting);
  if (found.profile) return startAs(deps, starting, found.profile);
  if (request.isNew) return { ...start, refused: { ok: false, error: found.why } };
  return withoutAgent(deps, starting, found.why);
}

/** What goes wrong here must not start a session without its agent's limits: it starts nothing, and says why. */
function withAgentOf(deps: AgentLaunchDeps, request: LaunchRequest, start: StartOptions): StartOptions {
  try {
    return launchWithAgent(deps, request, start);
  } catch (err) {
    deps.log.error(`[agents] ${request.sessionId} could not be started with its agent`, err);
    return { ...start, refused: { ok: false, error: `The agent could not be set up: ${messageOf(err)}` } };
  }
}

/** A change of a session's links, which never fails what the session does. */
function changingLinks(deps: AgentLaunchDeps, sessionId: string, change: () => unknown): void {
  try {
    change();
    const link = deps.links.linkOf(sessionId);
    if (link) deps.changed(link.profileId);
  } catch (err) {
    deps.log.error(`[agents] the agent of ${sessionId} could not be recorded`, err);
  }
}

class AgentLaunches {
  #deps: AgentLaunchDeps | null = null;
  #refusal: StartRefusal | null = null;

  connect(deps: AgentLaunchDeps): void {
    this.#deps = deps;
    this.#refusal = null;
  }

  checkWith(refusal: StartRefusal): void {
    this.#refusal = refusal;
  }

  /** The start with what its agent puts in it; `refused` when it must not happen. */
  withAgent(request: LaunchRequest, start: StartOptions): StartOptions {
    if (!this.#deps || start.isPlainTerminal) return start;
    return withAgentOf(this.#deps, request, start);
  }

  /** A new session that no window asked for is checked here, as the dialog checks one: null when it may start. */
  async refusal({ event, isNew, projectPath }: LaunchRequest, { sessionOptions, agentLink, agentBySession }: StartOptions, cli: string | null): Promise<string | null> {
    if (!this.#refusal || event || !isNew || !agentLink) return null;
    const claudeConfigDir = sessionOptions?.claudeConfigDir;
    const on = cliOf(cli);
    return this.#refusal({
      profileId: agentLink.profileId,
      projectId: agentLink.projectId,
      projectPath,
      ...(on && { cli: on }),
      bySession: !!agentBySession,
      ...(claudeConfigDir && { claudeConfigDir }),
    });
  }

  /** What a scheduled task's start is made with: its agent, whether a session asked for it, and its own settings. */
  scheduled(scheduleId: string): { profileId: string; bySession: boolean; config: Record<string, unknown> } | null {
    const found = this.#deps?.scheduleOf(scheduleId);
    return found?.profileId ? { profileId: found.profileId, bySession: found.approval?.by !== 'user', config: found.config ?? {} } : null;
  }

  /** The options a scheduled task's session would start with, from the ones of its folder and its own: its agent's go over them as at the launch. */
  scheduledOptions(scheduleId: string, on: string, options: Record<string, unknown>): Record<string, unknown> {
    const scheduled = this.#deps?.scheduleOf(scheduleId) ?? null;
    const profile = scheduled?.profileId ? this.#deps?.profile(scheduled.profileId) : null;
    const cli = cliOf(on);
    if (!scheduled || !profile || !cli) return options;
    const asked = withTaskChoices({ ...options, scheduleId }, cli, scheduled, true);
    return agentPolicy({ options: asked, cli, profile, saved: null, starter: starterOf(asked, scheduled.approval) }).options;
  }

  /** The check of a start before anything is made for it: work that waits asks it while it can still wait. */
  async startRefusal(request: Parameters<StartRefusal>[0]): Promise<string | null> {
    return this.#refusal ? this.#refusal(request) : null;
  }

  /** The session has started, under `sessionId`. One that has a link keeps it. */
  started(sessionId: string, link: AgentSessionLink): void {
    const deps = this.#deps;
    if (deps) changingLinks(deps, sessionId, () => deps.links.linkSession({ ...link, sessionId }));
  }

  /** The session is known under another id now; the old one is gone. */
  moved(from: string, to: string): void {
    const deps = this.#deps;
    if (!deps) return;
    changingLinks(deps, to, () => {
      deps.links.moveLink(from, to);
      deps.files.moved(from, to);
    });
  }

  /** A new conversation of the same process (a fork, a plan accepted, /clear): the old one keeps its agent. */
  inherited(from: string, to: string): void {
    const deps = this.#deps;
    if (deps) changingLinks(deps, to, () => deps.links.copyLink(from, to));
  }

  /** The name of an agent that uses this Claude account, or null. */
  accountUser(claudeConfigDir: string): string | null {
    return this.#deps?.profiles().find((profile) => profile.claudeConfigDir === claudeConfigDir)?.name ?? null;
  }
}

export type { AgentLaunches };

/** Launches of their own, for a test. */
export function createAgentLaunches(): AgentLaunches {
  return new AgentLaunches();
}

/** The launches of the app. */
export const agentLaunches = createAgentLaunches();
