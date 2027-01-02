// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Start, resume and fork sessions for a remote client, the way the window
// does (resolveDefaultSessionOptions of the session dialogs, and the
// shell's launchNewSession and openSession, in src/renderer), but with the session id minted here so
// the caller knows it before the PTY writes anything.

import crypto from 'crypto';
import { fieldsOf } from '../common/unknown-values';
import type { LaunchAgain } from './app/session-launches';
import { agentCliOf } from './schedules/agent';
import { findOpenSession } from './session-launch';
import { withSetup, type WorktreeSetup } from './worktree-setup';
import type { SessionOrigin } from '../../shared/src/session-origin';

/** The options of a session, as open-terminal reads them. */
type SessionOptions = Record<string, unknown>;

/** The part of the app's open session (main.js activeSessions) that this module reads. */
interface OpenSession {
  exited?: boolean;
  realSessionId?: string;
}

/** The legacy page module session-config (UMD, still JavaScript): what is used here. */
interface SessionConfigModule {
  FIELDS: Record<string, unknown>;
  fieldsFor(runtime: string): Array<{ key: string; newOnly?: boolean }>;
  own(values: unknown, key: string): boolean;
  resolveOptions(runtime: string, defaults: unknown, overrides: unknown): SessionOptions;
}

export interface LaunchSpec {
  mode?: string;
  sessionId?: string;
  projectPath?: string;
  projectId?: string | undefined;
  trackId?: string | undefined;
  runtime?: string;
  initialPrompt?: string | undefined;
  options?: SessionOptions;
  planItem?: unknown;
  scheduleId?: string;
}

/** What only code in the main process may say about a launch. */
export interface TrustedLaunch {
  launch?: { launchedBy?: string; squadId?: string; squadName?: string };
  /** The session the new one continues, and so may read (remote-handoff.ts). */
  continueFrom?: string;
  /** Another session asks for it: nobody answers Claude there, so the trust of the attached folders is recorded again. */
  renewTrust?: boolean;
  /** Where the user asks for it from, when not from the window. A session that goes on keeps what is said of its start. */
  origin?: SessionOrigin;
  /** The post-create command to run in front of the CLI, in the worktree an agent asked for. Never in the options, which are saved. */
  setup?: WorktreeSetup;
  /** A task run now from a phone or Axiboard Server: nothing of its session is shown there, so one that cannot start is said. */
  unseen?: boolean;
  /** What a session with no conversation yet is started again with, once it was stopped for that (remote-restart.ts). */
  again?: LaunchAgain;
}

export interface LaunchResult {
  sessionId?: string;
  alreadyRunning?: boolean;
  error?: string;
}

interface OpenTerminalResult {
  ok?: boolean;
  error?: string;
  reattached?: boolean;
}

interface CachedSessionRow {
  projectPath: string;
  runtime?: string;
}

interface ScheduleLaunch {
  error?: string;
  runtime?: string;
  schedule: { id: string; prompt?: string; sessionConfig?: Record<string, unknown> };
  target: { projectPath: string; projectId?: string; trackId?: string };
}

interface SessionLauncherDeps {
  openTerminal(sessionId: string, projectPath: string, isNew: boolean, options: SessionOptions): Promise<OpenTerminalResult | null | undefined>;
  effectiveSettings(projectPath: string): SessionOptions | null | undefined;
  sessionConfig: SessionConfigModule;
  getCachedSession(sessionId: string | undefined): CachedSessionRow | null | undefined;
  activeSessions: Map<string, OpenSession>;
  onLaunched?: (sessionId: string) => void;
  resolveScheduleLaunch?: (scheduleId: string) => ScheduleLaunch | null | undefined;
  /** Why a CLI cannot start in a folder, as its shell does not find it (agents/preflight.ts); null when it may. */
  /** What a session that never wrote a conversation was started with (app/session-launches.ts). */
  launchKept?: (sessionId: string) => LaunchAgain | null;
  missingCli?: (cli: string, projectId: string | null, projectPath: string) => Promise<string | null>;
}

/**
 * Takes out of a client's options what only the computer may say: who started the session (`launch`, which would
 * make it look like another's child), where the user started it from (`origin`), and the one it continues, which it
 * would be given to read (`continueFrom`), and what only main puts in an agent's session (agents/agent-launch.ts).
 * What the main process says of them itself (`trusted`) goes in.
 */
function applyTrusted(options: SessionOptions, trusted: TrustedLaunch | null, isNew: boolean): void {
  delete options.launch;
  delete options.origin;
  delete options.continueFrom;
  delete options.renewTrust;
  delete options.agentStart;
  delete options.agentClaudeConfigDir;
  delete options.agentShown;
  if (options.type === 'terminal') return;
  const { launch, origin, continueFrom, renewTrust } = trusted ?? {};
  if (launch) options.launch = { ...launch };
  if (origin && isNew) options.origin = origin;
  if (continueFrom) options.continueFrom = continueFrom;
  if (renewTrust) options.renewTrust = true;
}

/** Every option any CLI reads. */
const allFields = (sessionConfig: SessionConfigModule): ReturnType<SessionConfigModule['fieldsFor']> => Object.keys(sessionConfig.FIELDS).flatMap((runtime) => sessionConfig.fieldsFor(runtime));

/** The folder's defaults for every option any CLI reads, as the window resolves them. */
function folderDefaults(deps: SessionLauncherDeps, projectPath: string): SessionOptions {
  const { sessionConfig } = deps;
  const effective = deps.effectiveSettings(projectPath) || {};
  const keys = new Set(allFields(sessionConfig).map((field) => field.key));
  return Object.fromEntries([...keys].filter((key) => sessionConfig.own(effective, key)).map((key) => [key, effective[key]]));
}

/** What lifts every check. Never taken from the folder for what a client left out: its form showed the CLI's own default. */
const WIDEST: SessionOptions = { permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access', dangerouslySkipPermissions: true };

/**
 * The options a client sent, and the folder's for what it left out: one that could not read them sends few or none, and
 * the session would start without the folder's permission mode. What was sent stays, null too. A conversation that goes
 * on takes nothing that is read only when one starts (newOnly). With no options at all, all is as the folder says.
 */
function overFolder(deps: SessionLauncherDeps, sent: SessionOptions | undefined, projectPath: string, goesOn: boolean): SessionOptions {
  const folder = folderDefaults(deps, projectPath);
  if (!sent) return folder;
  const left = new Set(goesOn ? allFields(deps.sessionConfig).flatMap(({ key, newOnly }) => (newOnly ? [key] : [])) : []);
  return { ...Object.fromEntries(Object.entries(folder).filter(([key, value]) => !left.has(key) && WIDEST[key] !== value)), ...sent };
}

/** An unset choice is said as '', null or nothing. */
const valueText = (value: unknown): string => JSON.stringify(value === '' || value === undefined ? null : value);

/**
 * A phone's or Axiboard Server's form sends every option it shows, mostly the folder's. For a session of an agent, what
 * differs from the folder's is what the user chose, which goes over the agent's (agentOverrides); and the permissions the
 * form showed are not widened by the agent's (agentShown, read in agents/launch-policy.ts).
 */
function markFormChoices(deps: SessionLauncherDeps, options: SessionOptions, projectPath: string, given: SessionOptions | null): void {
  if (!given || options.type === 'terminal') return;
  const runtime = typeof options.runtime === 'string' ? options.runtime : 'claude';
  const folder = folderDefaults(deps, projectPath);
  const usual = deps.sessionConfig.resolveOptions(runtime, folder, {});
  const keys = deps.sessionConfig.fieldsFor(runtime).map((field) => field.key);
  const sent = keys.filter((key) => deps.sessionConfig.own(given, key));
  const changed = sent.filter((key) => valueText(given[key]) !== valueText(folder[key]) && valueText(given[key]) !== valueText(usual[key]));
  const chosen = { ...Object.fromEntries(changed.map((key) => [key, given[key]])), ...fieldsOf(given.agentOverrides) };
  if (Object.keys(chosen).length) options.agentOverrides = chosen;
  options.agentShown = sent;
}

/** Whether the user starts it from a paired device or from Axiboard Server, and not a task of theirs. */
const isFromDevice = (spec: LaunchSpec, trusted: TrustedLaunch | null): boolean => (trusted?.origin === 'phone' || trusted?.origin === 'terminal') && !spec.scheduleId;

/** The options of a client's form, or null: a task's own are its choices, not a form's. */
const formOf = (spec: LaunchSpec, trusted: TrustedLaunch | null): SessionOptions | null => (isFromDevice(spec, trusted) ? (spec.options ?? null) : null);

export function isRunning(activeSessions: SessionLauncherDeps['activeSessions'], sessionId: string | undefined): boolean {
  for (const [key, session] of activeSessions) {
    if (!session.exited && (key === sessionId || session.realSessionId === sessionId)) return true;
  }
  return false;
}

/** What the terminal is opened with, or the answer when nothing is. */
type Planned = { sessionId: string; projectPath: string; isNew: boolean; options: SessionOptions } | { result: LaunchResult };

/** Said of a session that cannot be resumed or forked. */
const NOTHING_SAVED = 'This session has no saved conversation to go on from. Start a new session.';

/**
 * A session whose program ended before it wrote a conversation: started again under its own id with what it was started
 * with, its first prompt too, and over that what was chosen now. As its window does (renderer/app/shell/open-session.ts).
 */
function startingAgain(deps: SessionLauncherDeps, { mode, sessionId, options }: LaunchSpec, trusted: TrustedLaunch | null): Planned {
  const kept = sessionId !== undefined && mode === 'resume' ? (trusted?.again ?? deps.launchKept?.(sessionId)) : null;
  // As after a plain terminal: there is nothing to go on from.
  if (!kept || sessionId === undefined) return { result: { error: NOTHING_SAVED } };
  if (isRunning(deps.activeSessions, sessionId)) return { result: { sessionId, alreadyRunning: true } };
  return { sessionId, projectPath: kept.projectPath, isNew: false, options: { ...kept.options, ...options } };
}

/** A session gone on with: resumed under its own id, or forked under a new one. */
function goingOn(deps: SessionLauncherDeps, spec: LaunchSpec, trusted: TrustedLaunch | null): Planned {
  const row = deps.getCachedSession(spec.sessionId);
  if (!row || spec.sessionId === undefined) return startingAgain(deps, spec, trusted);
  const projectPath = row.projectPath;
  const options = overFolder(deps, spec.options, projectPath, true);
  if (row.runtime) options.runtime = row.runtime;
  if (spec.mode === 'resume') {
    if (isRunning(deps.activeSessions, spec.sessionId)) return { result: { sessionId: spec.sessionId, alreadyRunning: true } };
    return { sessionId: spec.sessionId, projectPath, isNew: false, options };
  }
  options.forkFrom = spec.sessionId;
  return { sessionId: crypto.randomUUID(), projectPath, isNew: true, options };
}

/** A session of an agent goes over the folder's options, and runs on the agent's CLI when none is named. A task's options are whole. */
function withRuntime(deps: SessionLauncherDeps, spec: LaunchSpec, projectPath: string): SessionOptions {
  const agent = spec.options?.['agentProfileId'];
  if (typeof agent !== 'string' || !agent) return { ...((spec.scheduleId && spec.options) || overFolder(deps, spec.options, projectPath, false)), runtime: spec.runtime || 'claude' };
  return { ...folderDefaults(deps, projectPath), ...spec.options, runtime: spec.runtime || agentCliOf(agent) || 'claude' };
}

/** The options of a new session's CLI, or of a plain terminal. */
function cliOptions(deps: SessionLauncherDeps, spec: LaunchSpec, projectPath: string): SessionOptions {
  if (spec.runtime === 'terminal') return { type: 'terminal' };
  const options = withRuntime(deps, spec, projectPath);
  if (spec.scheduleId) options.scheduleId = spec.scheduleId;
  return options;
}

function startingNew(deps: SessionLauncherDeps, spec: LaunchSpec): Planned {
  if (!spec.projectPath) return { result: { error: 'A new session needs a folder' } };
  const projectPath = spec.projectPath;
  const sessionId = crypto.randomUUID();
  const options = cliOptions(deps, spec, projectPath);
  if (spec.projectId) {
    options.projectId = spec.projectId;
    if (spec.trackId) options.trackId = spec.trackId;
    // The project page links the item to the session, as from the window.
    if (spec.planItem && options.type !== 'terminal') options.planItem = spec.planItem;
  }
  return { sessionId, projectPath, isNew: true, options };
}

function planned(deps: SessionLauncherDeps, spec: LaunchSpec, trusted: TrustedLaunch | null): Planned {
  if (spec.mode === 'resume' || spec.mode === 'fork') return goingOn(deps, spec, trusted);
  if (spec.mode === 'new') return startingNew(deps, spec);
  return { result: { error: `Unknown launch mode: ${spec.mode}` } };
}

/** What every session started from here gets, whatever its mode. */
function finishOptions(options: SessionOptions, spec: LaunchSpec, trusted: TrustedLaunch | null, isNew: boolean): void {
  if (spec.initialPrompt && options.type !== 'terminal') options.initialPrompt = spec.initialPrompt;
  applyTrusted(options, trusted, isNew);

  // Nobody may be at the desktop to answer its question about trusting
  // attached folders: Claude's own shows in the terminal the phone sees.
  if (options.type !== 'terminal') options.unattended = true;
}

/**
 * Whether the user started it and can review its changes: a session they start from a paired device, and anything they
 * start at Axiboard Server's interface, a task's Run now too, as at the window.
 */
const isReviewable = (spec: LaunchSpec, trusted: TrustedLaunch | null): boolean => isFromDevice(spec, trusted) || trusted?.origin === 'terminal';

/**
 * Whether Claude shows its changes in Axiboard, to review. A device reviews
 * them too, so a session started there goes by the setting, as one of the
 * window does. Any other has Claude ask in its terminal: nobody may be there.
 * A task's own options may still say no (one imported from an old schedule
 * file does).
 */
function chooseReview(deps: SessionLauncherDeps, options: SessionOptions, projectPath: string, isReviewed: boolean): void {
  if (options.type === 'terminal') return;
  const declined = !!options.scheduleId && options.mcpEmulation === false;
  options.mcpEmulation = isReviewed && !declined && deps.effectiveSettings(projectPath)?.['mcpEmulation'] === true;
}

/** The id of the open session: another launch may have been faster, and its session may have another id by now. */
function openedAs(activeSessions: SessionLauncherDeps['activeSessions'], sessionId: string, openBefore: Set<OpenSession>, reattached: boolean | undefined): string {
  const [openId] = (reattached && findOpenSession<OpenSession>(activeSessions, sessionId, openBefore)) || ([sessionId] as const);
  return openId;
}

/** Why a run nobody sees would end at once. One seen in a window starts, and its shell says it there. */
async function unseenRefusal(deps: SessionLauncherDeps, runtime: string, target: ScheduleLaunch['target'], trusted: TrustedLaunch | undefined): Promise<string | null> {
  if (!trusted?.unseen || !deps.missingCli) return null;
  return deps.missingCli(runtime, target.projectId ?? null, target.projectPath);
}

export function createSessionLauncher(deps: SessionLauncherDeps): {
  launch(spec: LaunchSpec, trusted?: TrustedLaunch): Promise<LaunchResult>;
  runSchedule(scheduleId: string, trusted?: TrustedLaunch): Promise<LaunchResult>;
  defaultOptions(projectPath: string): SessionOptions;
} {
  const { activeSessions, sessionConfig, onLaunched = () => {}, resolveScheduleLaunch = () => null } = deps;
  const defaultOptions = (projectPath: string): SessionOptions => folderDefaults(deps, projectPath);

  /**
   * spec: { mode: 'new'|'resume'|'fork', sessionId (resume, fork), projectPath,
   * projectId, trackId, runtime ('claude'|'codex'|'terminal'), initialPrompt,
   * options, planItem { file, itemText }, scheduleId }. Resolves { sessionId }
   * or { error }. Resuming a session that is open already, or that another
   * launch opened meanwhile, also says `alreadyRunning`.
   *
   * `trusted` comes from code in the main process, never from a client:
   * { launch: { launchedBy, squadId, squadName } } says which session started
   * this one. The spec's own `options.launch` is dropped, so a phone cannot
   * make a session look like another's child.
   */
  async function launch(spec: LaunchSpec, trusted: TrustedLaunch | null = {}): Promise<LaunchResult> {
    const plan = planned(deps, spec, trusted);
    if ('result' in plan) return plan.result;
    const { sessionId, projectPath, isNew, options } = plan;
    finishOptions(options, spec, trusted, isNew);
    chooseReview(deps, options, projectPath, isReviewable(spec, trusted));
    markFormChoices(deps, options, projectPath, formOf(spec, trusted));

    const openBefore = new Set(activeSessions.values());
    const result = await withSetup(sessionId, trusted?.setup, () => deps.openTerminal(sessionId, projectPath, isNew, options));
    if (!result?.ok) return { error: result?.error || 'Could not start the session' };
    const openId = openedAs(activeSessions, sessionId, openBefore, result.reattached);
    onLaunched(openId);
    return { sessionId: openId, ...(result.reattached && { alreadyRunning: true }) };
  }

  /** Start a schedule's session now, with the schedule's own options, as the window's Run now does. */
  async function runSchedule(scheduleId: string, trusted?: TrustedLaunch): Promise<LaunchResult> {
    const resolved = resolveScheduleLaunch(scheduleId);
    if (!resolved || resolved.error) return { error: resolved?.error || 'Schedule not found' };
    const { schedule, target } = resolved;
    const runtime = resolved.runtime || 'claude';
    const why = await unseenRefusal(deps, runtime, target, trusted);
    if (why) return { error: why };
    const options = sessionConfig.resolveOptions(runtime, deps.effectiveSettings(target.projectPath) || {}, schedule.sessionConfig?.[runtime] || {});
    return launch({ mode: 'new', projectPath: target.projectPath, projectId: target.projectId, trackId: target.trackId, runtime, initialPrompt: schedule.prompt, scheduleId: schedule.id, options }, trusted);
  }

  return { launch, runSchedule, defaultOptions };
}
