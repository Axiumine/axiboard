// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a session starts another one (start_session, in session-control.ts):
// what it may choose, the checks before the launch, and the turn each start
// waits for. A start that goes on with another session's conversation is in
// manage/resume-session.ts. The apps outside Axiboard (external/) check their
// prompts and make their options here too.
//
// Agents choose the CLI, the model and the effort of a session they start, and
// whether it runs in a new worktree, never its permissions: every other option
// comes from its folder's settings, and its prompt is always sent as text (see
// startingPrompt, in session-control-worktree.ts). For what they leave out of
// the three, the user may have made a choice (start-choice.ts). With "agent" it
// is a session of one of the user's agents (agents/): its CLI, and what the
// launch adds of it (agents/agent-launch.ts).

import { resolveOptions } from '../../shared/src/session-config';
import { qualityHooks } from './agents/quality/hooks';
import { withDoneWhen } from './agents/quality/report';
import { present } from '../common/present';
import { fieldsOf } from '../common/unknown-values';
import { MODEL_NAME, PROVIDER_MODEL, VARIANT_NAME } from '../../shared/src/settings-work';
import type { LaunchLimits, LimitSettings } from './launch-limits';
import type { Destination, PlaceArgs } from './manage/destination';
import type { ResumeArgs, ResumeCall } from './manage/resume-session';
import type { createSquadLinks, LaunchLink } from './manage/squad-link';
import type { FollowedSession } from './session-control-live';
import { CANCELLED, NOT_OPEN, TURNED_OFF, refuse } from './session-control-messages';
import type { Cli, ControlLiveState, SessionMeta } from './session-control-types';
import { carryAnswers, newWorktree, startingPrompt, type CreateWorktree, type NewWorktree } from './session-control-worktree';
import { MODEL_OPTIONS, withStartChoice } from './start-choice';
import type { WorktreeSetup } from './worktree-setup';

/** The settings that apply in a folder (effectiveSettings), as far as they are read here. */
export interface FolderSettings extends LimitSettings {
  agentSessions?: boolean;
  agentSessionsRead?: string;
}

/** The arguments of start_session, checked by readArguments. */
export interface StartArgs extends PlaceArgs {
  prompt: string;
  cli?: Cli;
  model?: string;
  effort?: string;
  name?: string;
  worktree?: string;
  resume?: string;
  forkFrom?: string;
  /** The slug of an agent. */
  agent?: string;
  /** The condition that says the work is done. */
  done_when?: string;
}

/** What the starts, the messages and the search of sessions read of the agents (app/agent-tools-wiring.ts). */
export interface SessionAgents {
  /** The agent with this slug that sessions may call, or the call ends. */
  named(slug: string): { id: string; cli: Cli; name: string };
  /** Why its session must not start now, in words; null when it may. */
  refusal(agentId: string, start: { cli: Cli; projectId: string | null; projectPath: string }): Promise<string | null>;
  /** Ends the call when `sessionId` is of an agent that sessions may not call, and that is not the caller's own. */
  checkGoOn(callerId: string, sessionId: string): void;
  /** `text` under Axiboard's line of who speaks, when an agent speaks or is spoken to; else as it is. */
  said(from: string, to: { agentId?: string; sessionIds?: string[] }, text: string): string;
  /** The sessions of an agent the caller may name. */
  sessionsOf(callerId: string, slug: string): string[];
  /** The sessions of the caller's own agent in its project. */
  pastOf(callerId: string): string[];
}

/** What starts a session (createSessionLauncher, in remote-launch.ts). */
export interface Launcher {
  launch(request: Record<string, unknown>, extra: { launch: LaunchLink; setup?: WorktreeSetup; renewTrust?: boolean }): Promise<{ error?: string; sessionId: string }>;
}

/** What the starts need of the app and of session-control.ts, where each is described. */
export interface SessionStartsDeps {
  launcher: Launcher;
  db: { getMeta(id: string): SessionMeta | null | undefined };
  live: { noteStarted(id: string): string; currentId(id: string): string };
  limits: Pick<LaunchLimits, 'refusalFor' | 'quotaRefusal'>;
  squadLinks: ReturnType<typeof createSquadLinks>;
  resumed: { start(caller: FollowedSession, args: ResumeArgs, call: ResumeCall): Promise<unknown> };
  runningSession: (id: string) => ControlLiveState | null;
  destination: (callerId: string, callerFolder: string, args: PlaceArgs) => Destination;
  settingsFor: (folder: string) => FolderSettings;
  isCliEnabled: (cli: string) => boolean;
  createWorktree: CreateWorktree;
  carryClaudeAnswers: (from: string, to: string) => Promise<unknown>;
  newId: () => string;
  log: { error: (...args: unknown[]) => void };
  /** None where there are no agent profiles. */
  agents?: SessionAgents | undefined;
}

/** The session that asks, and the settings of its folder: its limits are the ones that hold. */
interface Asking {
  session: ControlLiveState;
  settings: FolderSettings;
}

/** Where the new session goes, and with what. */
interface StartPlan extends Destination {
  cli: Cli;
  options: Record<string, unknown>;
  /** The options without the model and the effort of the user's choice, which the CLI may not have (start-choice.ts). */
  fallback?: Record<string, unknown>;
  agentId?: string | undefined;
}

/** What of the call goes on to the launch. */
interface Asked {
  prompt: string;
  name: string | undefined;
  worktree: string | undefined;
  callerFolder: string;
}

const DEFAULT_CLI: Cli = 'claude';
export const CLI_NAMES = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' };

const refuseIf = (why: string | null | undefined): void => {
  if (why) refuse(why);
};
const refuseIfCancelled = (signal?: AbortSignal): void => {
  if (signal?.aborted) refuse(CANCELLED);
};

const NO_AGENTS = 'There are no agents here.';
const AGENT_KEPT = '"agent" does not go with "resume" or "forkFrom": a conversation keeps the agent it began with.';

// --- What an agent may choose ---

/** The agent's prompt, checked as it was written. */
export function checkedPrompt(prompt: string): string {
  if (!prompt.trim() || prompt.includes('\0')) refuse('"prompt" must not be blank or contain NUL characters.');
  return prompt;
}

function checkedModel(cli: Cli, model: string): string {
  if (!MODEL_NAME.test(model)) refuse('"model" must be a model name: letters, digits and . _ : / @ [ ] -, starting with a letter or a digit.');
  if (!MODEL_OPTIONS[cli].efforts && !PROVIDER_MODEL.test(model)) refuse(`"model" must be "provider/model" for ${cli}.`);
  return model;
}

function checkedEffort(cli: Cli, effort: string): string {
  const { efforts } = MODEL_OPTIONS[cli];
  if (!efforts && !VARIANT_NAME.test(effort)) refuse(`"effort" must be the name of one of the model's variants for ${cli}: letters, digits and . _ -, starting with a letter or a digit.`);
  if (efforts && !efforts.includes(effort)) refuse(`"effort" must be one of ${efforts.join(', ')} for ${cli}.`);
  return effort;
}

/**
 * What an agent's session starts with besides: which agent, and the model and the effort the caller named, which the
 * launch puts over the agent's.
 */
function withAgentOptions(options: Record<string, unknown>, cli: Cli, agentId: string | undefined, { model, effort }: StartArgs): Record<string, unknown> {
  if (agentId === undefined) return options;
  const keys = MODEL_OPTIONS[cli];
  const agentOverrides = { ...(model !== undefined && { [keys.model]: model }), ...(effort !== undefined && { [keys.effort]: effort }) };
  return { ...options, agentProfileId: agentId, agentHow: 'called', agentOverrides };
}

/** The new session's options: its folder's settings, then the model and the effort the agent chose. */
export function launchOptions(cli: Cli, settings: FolderSettings, { model, effort }: { model?: string; effort?: string }): Record<string, unknown> {
  const options = resolveOptions(cli, { ...settings }, {});
  const keys = MODEL_OPTIONS[cli];
  if (model !== undefined) options[keys.model] = checkedModel(cli, model);
  if (effort !== undefined) options[keys.effort] = checkedEffort(cli, effort);
  return options;
}

// --- The starts ---

export class SessionStarts {
  private readonly deps: SessionStartsDeps;
  private lastStart: Promise<unknown> = Promise.resolve();

  constructor(deps: SessionStartsDeps) {
    this.deps = deps;
  }

  /** Starts run one at a time, for the whole app: each one's checks must see what the one before it started. */
  readonly inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const start = this.lastStart.then(work);
    this.lastStart = start.catch(() => {}); // its own caller gets the error
    return start;
  };

  /** start_session. */
  start(caller: FollowedSession, args: StartArgs, signal?: AbortSignal): Promise<unknown> {
    return this.inTurn(() => this.startNow(caller, args, signal));
  }

  /**
   * No other start runs meanwhile, and the only wait before the launch's last check is for the
   * account's usage: a cancellation is looked for again after it. The worktree and Claude's answers come last.
   */
  private async startNow(caller: FollowedSession, args: StartArgs, signal: AbortSignal | undefined): Promise<unknown> {
    const { limits, resumed } = this.deps;
    refuseIfCancelled(signal);
    const prompt = withDoneWhen(checkedPrompt(args.prompt), args.done_when);
    const asking = this.askingOf(caller.id);
    const source = args.resume ?? args.forkFrom;
    if (source !== undefined) {
      if (args.agent !== undefined) refuse(AGENT_KEPT);
      return this.withGoal(
        args,
        resumed.start(caller, args, {
          // The call may name it by an id it had before, and its agent is linked to the one it has now.
          prompt: this.said(caller.id, { sessionIds: [this.deps.live.currentId(source)] }, prompt),
          callerFolder: asking.session.projectPath,
          callerSettings: asking.settings,
          stillWanted: () => {
            refuseIfCancelled(signal);
          },
        }),
      );
    }
    refuseIf(limits.refusalFor(caller.id, asking.settings));
    const plan = this.planOf(caller.id, asking.session, args);
    refuseIf(await limits.quotaRefusal(plan.cli, plan.project?.id ?? null, asking.settings));
    // The launch checks an agent's start too (agents/agent-launch.ts): asked here first when a worktree would be left behind.
    if (args.worktree !== undefined) refuseIf(await this.agentRefusal(plan));
    refuseIfCancelled(signal);
    const spoken = this.said(caller.id, { ...(plan.agentId !== undefined && { agentId: plan.agentId }) }, prompt);
    return this.withGoal(args, this.launch(caller, plan, { prompt: spoken, name: args.name, worktree: args.worktree, callerFolder: asking.session.projectPath }));
  }

  /** Keeps the condition with the session, for its report (agents/quality/report.ts). */
  private async withGoal({ done_when: doneWhen }: StartArgs, starting: Promise<unknown>): Promise<unknown> {
    const started = await starting;
    const { sessionId } = fieldsOf(started);
    if (doneWhen?.trim() && typeof sessionId === 'string') qualityHooks.goalSet(sessionId, doneWhen.trim());
    return started;
  }

  private said(callerId: string, to: Parameters<SessionAgents['said']>[1], prompt: string): string {
    return this.deps.agents?.said(callerId, to, prompt) ?? prompt;
  }

  private async agentRefusal({ agentId, cli, project, folder }: StartPlan): Promise<string | null> {
    if (agentId === undefined) return null;
    // There is an agent only where there are agents (agentOf).
    return present(this.deps.agents, 'agents').refusal(agentId, { cli, projectId: project?.id ?? null, projectPath: folder });
  }

  private agentOf(slug: string | undefined): ReturnType<SessionAgents['named']> | null {
    if (slug === undefined) return null;
    return (this.deps.agents ?? refuse(NO_AGENTS)).named(slug);
  }

  /** The caller, if it runs and its folder lets it start sessions. */
  private askingOf(callerId: string): Asking {
    const session = this.deps.runningSession(callerId) ?? refuse(NOT_OPEN);
    const settings = this.deps.settingsFor(session.projectPath);
    if (!settings.agentSessions) refuse(TURNED_OFF);
    return { session, settings };
  }

  private planOf(callerId: string, session: ControlLiveState, args: StartArgs): StartPlan {
    const { destination, settingsFor, isCliEnabled } = this.deps;
    const place = destination(callerId, session.projectPath, args);
    const settings = settingsFor(place.folder);
    if (!settings.agentSessions) refuse(TURNED_OFF);
    // An agent runs on its CLI unless the caller names another.
    const agent = this.agentOf(args.agent);
    const named = agent ? { ...args, cli: args.cli ?? agent.cli } : args;
    const { cli, settings: chosen, fallback } = withStartChoice(named, session.runtime ?? DEFAULT_CLI, settings, isCliEnabled);
    if (!isCliEnabled(cli)) refuse(`${CLI_NAMES[cli]} is turned off in Axiboard's settings.`);
    const optionsOf = (from: FolderSettings): Record<string, unknown> => withAgentOptions(launchOptions(cli, from, args), cli, agent?.id, args);
    return { ...place, cli, options: optionsOf(chosen), ...(fallback && { fallback: optionsOf(fallback) }), agentId: agent?.id };
  }

  /** Its name in the caller's squad, or in a new one when the caller has none yet. */
  private linkFor(callerId: string, cli: Cli, wanted: string | undefined): { link: LaunchLink; hadSquad: boolean } {
    const { db, squadLinks, newId } = this.deps;
    const squadId = db.getMeta(callerId)?.squadId || null;
    const squadName = squadLinks.chooseName(wanted, cli, squadId);
    return { link: { launchedBy: callerId, squadId: squadId || newId(), squadName }, hadSquad: !!squadId };
  }

  /** Where it runs, and with what: the folder of the plan, or a new worktree on this branch. */
  private async placeFor({ project, folder, cli, options }: StartPlan, branch: string | undefined): Promise<{ place: NewWorktree; options: Record<string, unknown> }> {
    if (branch === undefined) return { place: { path: folder }, options };
    const place = await newWorktree(this.deps.createWorktree, project, { folder, branch, cli }, refuse);
    // A new folder has no settings of its own, so the global ones would apply: the options stay those of the start folder.
    // Claude's own Worktree option would make a second worktree inside this one.
    return { place, options: cli === 'claude' ? { ...options, worktree: false } : options };
  }

  /** Opens the session, a second time with `fallback` when its CLI refuses the model or the effort of the user's choice: `note` says so. */
  private async open(request: Record<string, unknown>, extra: Parameters<Launcher['launch']>[1], fallback: StartPlan['fallback']): Promise<{ sessionId: string; note?: string }> {
    const { launcher } = this.deps;
    const { error, sessionId } = await launcher.launch(request, extra);
    if (!error) return { sessionId };
    const again = fallback ? await launcher.launch({ ...request, options: fallback }, extra) : refuse(error);
    if (again.error) refuse(again.error);
    return { sessionId: again.sessionId, note: `Started without the model and the effort chosen in Axiboard's settings: ${error}` };
  }

  private async launch(caller: FollowedSession, plan: StartPlan, { prompt, name, worktree, callerFolder }: Asked) {
    const { deps } = this;
    const { cli, project, trackId } = plan;
    const { link, hadSquad } = this.linkFor(caller.id, cli, name);
    const { place, options } = await this.placeFor(plan, worktree);
    // Claude Code asks some questions once for a folder and keeps the answer there
    // (claude-trust.js): the new session gets its caller's, and does not ask again.
    if (cli === 'claude') await carryAnswers(deps.carryClaudeAnswers, callerFolder, place.path, deps.log);
    const projectId = project?.id ?? null;
    const launched = await this.open(
      {
        mode: 'new',
        projectPath: place.path,
        projectId,
        trackId,
        runtime: cli,
        initialPrompt: startingPrompt(prompt, place.setup),
        options,
      },
      { launch: link, renewTrust: true, ...(place.setup && { setup: place.setup }) },
      plan.fallback,
    );

    // Either id may have changed during the launch.
    const sessionId = deps.live.noteStarted(launched.sessionId);
    deps.squadLinks.join(caller.id, { sessionId, link, callerWas: link.launchedBy, hadSquad });
    return {
      sessionId,
      name: link.squadName,
      projectId,
      projectName: project?.name ?? null,
      folder: place.path,
      cli,
      ...(worktree !== undefined && { worktreePath: place.path }),
      ...(place.note && { postCreate: place.note }),
      ...(launched.note !== undefined && { note: launched.note }),
    };
  }
}
