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
// startingPrompt, in session-control-worktree.ts).

import { CLAUDE_EFFORTS, CODEX_EFFORTS, resolveOptions, type Choice } from '../../shared/src/session-config';
import type { LaunchLimits, LimitSettings } from './launch-limits';
import type { Destination, PlaceArgs } from './manage/destination';
import type { ResumeArgs, ResumeCall } from './manage/resume-session';
import type { createSquadLinks, LaunchLink } from './manage/squad-link';
import type { FollowedSession } from './session-control-live';
import { CANCELLED, NOT_OPEN, TURNED_OFF, refuse } from './session-control-messages';
import type { Cli, ControlLiveState, SessionMeta } from './session-control-types';
import { carryAnswers, newWorktree, startingPrompt, type CreateWorktree, type NewWorktree } from './session-control-worktree';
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
}

/** What starts a session (createSessionLauncher, in remote-launch.ts). */
export interface Launcher {
  launch(request: Record<string, unknown>, extra: { launch: LaunchLink; setup?: WorktreeSetup }): Promise<{ error?: string; sessionId: string }>;
}

/** What the starts need of the app and of session-control.ts, where each is described. */
export interface SessionStartsDeps {
  launcher: Launcher;
  db: { getMeta(id: string): SessionMeta | null | undefined };
  live: { noteStarted(id: string): string };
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

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,199}$/;
// OpenCode's model is "provider/model", and its effort one of that model's
// variants, which only its service lists (opencode-tools.js checks them there).
const PROVIDER_MODEL = /^[^/]+\/.+$/;
const VARIANT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// Where each CLI's options keep the model and the effort, and its efforts.
// The empty effort is the form's "Default": an agent leaves the effort out.
const effortNames = (efforts: Choice[]): string[] => efforts.flatMap(({ value }) => (value ? [value] : []));
const MODEL_OPTIONS: Record<Cli, { model: string; effort: string; efforts: string[] | null }> = {
  claude: { model: 'model', effort: 'effort', efforts: effortNames(CLAUDE_EFFORTS) },
  codex: { model: 'codexModel', effort: 'codexEffort', efforts: effortNames(CODEX_EFFORTS) },
  opencode: { model: 'opencodeModel', effort: 'opencodeEffort', efforts: null },
};

const refuseIf = (why: string | null | undefined): void => { if (why) refuse(why); };
const refuseIfCancelled = (signal?: AbortSignal): void => { if (signal?.aborted) refuse(CANCELLED); };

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
    const prompt = checkedPrompt(args.prompt);
    const asking = this.askingOf(caller.id);
    if ((args.resume ?? args.forkFrom) !== undefined) {
      return resumed.start(caller, args, { prompt, callerFolder: asking.session.projectPath, callerSettings: asking.settings, stillWanted: () => { refuseIfCancelled(signal); } });
    }
    refuseIf(limits.refusalFor(caller.id, asking.settings));
    const plan = this.planOf(caller.id, asking.session, args);
    refuseIf(await limits.quotaRefusal(plan.cli, plan.project?.id ?? null, asking.settings));
    refuseIfCancelled(signal);
    return this.launch(caller, plan, { prompt, name: args.name, worktree: args.worktree, callerFolder: asking.session.projectPath });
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
    const cli = args.cli ?? session.runtime ?? DEFAULT_CLI;
    if (!isCliEnabled(cli)) refuse(`${CLI_NAMES[cli]} is turned off in Axiboard's settings.`);
    return { ...place, cli, options: launchOptions(cli, settings, args) };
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

  private async launch(caller: FollowedSession, plan: StartPlan, { prompt, name, worktree, callerFolder }: Asked) {
    const { deps } = this;
    const { cli, project, trackId } = plan;
    const { link, hadSquad } = this.linkFor(caller.id, cli, name);
    const { place, options } = await this.placeFor(plan, worktree);
    // Claude Code asks some questions once for a folder and keeps the answer there
    // (claude-trust.js): the new session gets its caller's, and does not ask again.
    if (cli === 'claude') await carryAnswers(deps.carryClaudeAnswers, callerFolder, place.path, deps.log);
    const projectId = project?.id ?? null;
    const launched = await deps.launcher.launch({
      mode: 'new', projectPath: place.path, projectId, trackId, runtime: cli, initialPrompt: startingPrompt(prompt, place.setup), options,
    }, { launch: link, ...(place.setup && { setup: place.setup }) });
    if (launched.error) refuse(launched.error);

    // Either id may have changed during the launch.
    const sessionId = deps.live.noteStarted(launched.sessionId);
    deps.squadLinks.join(caller.id, { sessionId, link, callerWas: link.launchedBy, hadSquad });
    return {
      sessionId, name: link.squadName, projectId, projectName: project?.name ?? null, folder: place.path, cli,
      ...(worktree !== undefined && { worktreePath: place.path }), ...(place.note && { postCreate: place.note }),
    };
  }
}
