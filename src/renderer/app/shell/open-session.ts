// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting and opening sessions: launchNewSession (a new session as a pending
// row plus its terminal), the terminal header, the archive prompt before an
// archived session opens, openSession (resume), and the refit on window resize.
//
// Was legacy app.js lines 1162-1361 (R22a). app.js's state (the caches,
// pendingSessions, openSessions, ideLostSessions, the shared session map, the
// terminal header elements) is state.ts's; the other modules' functions are
// imported (R23c). showSession goes through its wrappers (terminal-manager's
// wrapShowSession), launchNewSession through this module's (wrapLaunchNewSession).
// injectPendingIntoTree is the project helpers' (projectHelpers()),
// openRawTerminalSession the launch dialogs' (its chain, which a session window
// wraps).
import type { OpenTerminalAnswer } from '../../../common/ipc/types';
import type { AppSession, PendingLaunch, PendingSession } from './state';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../../views/sidebar/page-lookups';
import { app, el, ideLostSessions, inFolder, openSessions, pendingSessions, sessionMap } from './state';
import { cleanDisplayName, encodeProjectPath } from '../../ui/utils';
import { readLaunchSpecs, rememberLaunchSpec } from '../../views/split/launch-specs';
import { createTerminalEntry, destroySession, fitAndScroll, safeFit } from '../../terminal/terminal-manager';
import { setSessionMcpActive } from '../../views/files/file-panel';
import { launchDialogs } from './seams';
import { isOverviewUnsaved, leaveOverview } from '../../views/overview/edit/leave';
import { projectHelpers } from '../../views/projects/helpers-island';
import { replayHooks } from '../../terminal/replay-hooks';
import { refreshSidebar } from './sidebar-controls';
import { pollActiveSessions, updateTerminalHeader } from './running';
import { loadProjects } from './projects';
import { showSession } from '../../terminal/terminal-manager';
import { withReveal } from '../../views/sidebar/reveal';
import { replaceable } from './replaceable';
import { addToCachedProjects } from './cached-projects';
import { answerOfStart, sayStartFailed } from './answer-of-start';
import type { StartedTerminal } from './answer-of-start';
import { launchOptionsOf, startedLaunch } from './launch-record';
import type { LaunchProject } from './launch-record';
import { throttled } from '../throttle';
import { present } from '../../../common/present';
import { agentsData } from '../../views/agent-profiles/agents-view-state';
import { paintSessionAgent } from '../../views/agent-profiles/session-agent';
import { paintSessionFacts } from '../../views/session-header/session-facts';

type Rec = Record<string, unknown>;

/** How a start is run: shown or not (`focus`), and told why when it did not happen (`onFailed`: the window that asked for it, from another window, hears it). */
interface LaunchNewSessionOptions {
  focus?: boolean;
  onFailed?: (error: string) => void;
}

/** launchNewSession's signature, for its wrappers. */
export type LaunchNewSessionFn = (project: LaunchProject, sessionOptions?: Rec | null, options?: LaunchNewSessionOptions) => Promise<string | undefined>;

/** What a failed start says when main gave no reason. */
const START_FAILED = 'The session did not start.';

/** A start that failed: said in its terminal, drawn as not running, shown when asked for while the terminal is still the session's, and told to the one who asked for it from another window. */
function startFailed(sessionId: string, entry: StartedTerminal, result: OpenTerminalAnswer, { show, onFailed }: { show: boolean; onFailed: LaunchNewSessionOptions['onFailed'] }): void {
  sayStartFailed(entry, result);
  if (pendingSessions.has(sessionId)) refreshSidebar();
  if (show && (openSessions.get(sessionId) as unknown) === entry) showSession(sessionId);
  onFailed?.(result.error || START_FAILED);
}

/** Puts a pending session in the cached project data, so that it appears in the sidebar immediately. */
function injectPending(session: AppSession & { projectPath: string }, folder: string): void {
  const { sessionId, projectPath } = session;
  sessionMap().set(sessionId, session);
  addToCachedProjects(session, projectPath, folder);
  projectHelpers().injectPendingIntoTree(session);
}

/** The row of a session about to start, until its transcript gives it its own. */
function newSessionRow(sessionId: string, projectPath: string, runtime: AppSession['runtime']): AppSession & { projectPath: string } {
  return {
    sessionId,
    summary: 'New session',
    firstPrompt: '',
    projectPath,
    runtime,
    name: null,
    starred: 0,
    archived: 0,
    messageCount: 0,
    modified: new Date().toISOString(),
    created: new Date().toISOString(),
  };
}

/** The agent the new row is of: the one it is started with, else the one of the session it forks. */
function markAgent(session: AppSession, options: ReturnType<typeof launchOptionsOf>): void {
  const forked = typeof options.forkFrom === 'string' ? sessionMap().get(options.forkFrom) : undefined;
  const agentId = options.agentProfileId ?? forked?.agentId;
  if (typeof agentId !== 'string') return;
  session.agentId = agentId;
  session.agentName = agentsData.get().rows.find((row) => row.id === agentId)?.name ?? forked?.agentName;
}

/** Where the new row is filed: the project and track it was launched from, and the scheduled task that started it. */
function fileSessionRow(session: AppSession, project: LaunchProject, options: ReturnType<typeof launchOptionsOf>): void {
  if (project.projectId) {
    session.projectId = project.projectId;
    session.trackId = project.trackId || null;
  }
  // Started by a scheduled task: the row shows the chip from the first
  // moment, not only once the DB has the link (main records it on spawn).
  if (options.scheduleId) {
    session.scheduleId = options.scheduleId;
    session.scheduledAt = new Date().toISOString();
  }
}

/** A session started with a name of its own (the question of Ask) keeps it, in place of its first message. */
export function nameSession(session: AppSession, name: unknown): void {
  if (typeof name !== 'string' || !name) return;
  session.name = name;
  void window.api.renameSession(session.sessionId, name);
}

async function launchNewSessionNow(project: LaunchProject, sessionOptions?: Rec | null, { focus = true, onFailed }: LaunchNewSessionOptions = {}): Promise<string | undefined> {
  // A temporary id. Claude is told to use it (--session-id); codex cannot be,
  // so main watches for its transcript and sends session-detected with the real
  // one, which re-keys everything below.
  const sessionId = crypto.randomUUID();
  const projectPath = project.projectPath;
  const session = newSessionRow(sessionId, projectPath, sessionOptions?.runtime || 'claude');

  // Launched from a project (or one of its tracks): main files the session
  // there when it spawns, and the Projects tab shows it right away.
  const options = launchOptionsOf(project, sessionOptions);
  fileSessionRow(session, project, options);
  markAgent(session, options);
  rememberLaunchSpec(sessionId, project, options);

  // Track as pending (no .jsonl yet), with its launch: a start that fails is made again as this one.
  const folder = encodeProjectPath(projectPath);
  const asked = Object.keys(options).length ? options : null;
  const pending: PendingSession = { session, projectPath, folder, launch: { options: asked } };
  pendingSessions.set(sessionId, pending);

  injectPending(session, folder);
  refreshSidebar();

  const entry = createTerminalEntry(session);

  // Open terminal in main process with session options
  const result = await answerOfStart(() => window.api.openTerminal(sessionId, projectPath, true, asked));
  if (!result.ok) {
    startFailed(sessionId, entry, result, { show: focus, onFailed });
    return;
  }
  // The session started. (The row object, not its id: the real id of a codex session may have re-keyed it.)
  pending.launch = startedLaunch(asked);
  nameSession(session, options.sessionName);
  setSessionMcpActive(sessionId, !!result.mcpActive);

  // A scheduled launch runs in the background: it shows up in the lists like
  // any session, but does not take over whatever the user is looking at.
  if (focus) showSession(sessionId);
  void pollActiveSessions();
  return sessionId;
}

// launchNewSession as the page calls it: the detached sidebar's press first
// brings the main window forward (views/sidebar/reveal.ts), and a session
// window or a project window replaces it (wrapLaunchNewSession; in a test's
// world, an assignment to the page global, which is this chain: replaceable.ts).
const launchNewSessionChain = replaceable<LaunchNewSessionFn>((...args) => withReveal('launchNewSession', launchOnceLeft)(...args));

/** One that comes on screen takes the place of the Overview, which may have something to save before. */
function launchOnceLeft(...args: Parameters<LaunchNewSessionFn>): Promise<string | undefined> {
  if (args[2]?.focus === false || !isOverviewUnsaved()) return launchNewSessionNow(...args);
  return leaveOverview().then((left) => (left ? launchNewSessionNow(...args) : undefined));
}

/** Start a new session (through its wrappers: wrapLaunchNewSession). */
export function launchNewSession(project: LaunchProject, sessionOptions?: Rec | null, options?: LaunchNewSessionOptions): Promise<string | undefined> {
  return launchNewSessionChain.call(project, sessionOptions, options);
}

/** Wraps launchNewSession: from now on every caller goes through `wrap(current)`. */
export function wrapLaunchNewSession(wrap: (current: LaunchNewSessionFn) => LaunchNewSessionFn): void {
  launchNewSessionChain.wrap(wrap);
}

// Legacy alias
export function openNewSession(project: LaunchProject): Promise<string | undefined> {
  return launchNewSession(project);
}

// The shells only name the profile in the terminal header. Main finds them again at each ask (on Windows that
// starts wsl.exe), so the header asks at most this often: the Settings panel asks for itself, and always.
const SHELL_PROFILES_MAX_AGE_MS = 5 * 60_000;
type ShellProfileName = { id: string; name: string };
let shellProfilesAsked: { at: number; list: Promise<ShellProfileName[]> } | null = null;

function shellProfiles(): Promise<ShellProfileName[]> {
  if (shellProfilesAsked && Date.now() - shellProfilesAsked.at < SHELL_PROFILES_MAX_AGE_MS) return shellProfilesAsked.list;
  const list = Promise.resolve(window.api.getShellProfiles());
  shellProfilesAsked = { at: Date.now(), list };
  // A list that could not be read is asked again by the next header.
  list.catch(() => {
    shellProfilesAsked = null;
  });
  return list;
}

export async function showTerminalHeader(session: AppSession): Promise<void> {
  const name = el('terminalHeaderName');
  name.textContent = cleanDisplayName(session.name || session.aiTitle || session.summary || null);
  const line = present(name.parentElement, 'the line of the header');
  paintSessionAgent(line, name, session);
  paintSessionFacts(line, name.nextSibling as Element | null, session, () => app.activeSessionId ?? '');
  el('terminalHeaderId').textContent = session.sessionId;
  // Not shown (the session's menu copies it): the same element shows the folder of a task's log.
  el('terminalHeaderId').classList.add('is-session-id');
  el('terminalHeader').style.display = '';
  updateTerminalHeader();

  // Show active shell profile
  try {
    const effective = await window.api.getEffectiveSettings(session.projectPath);
    const profileId = effective.shellProfile || 'auto';
    if (profileId === 'auto') {
      el('terminalHeaderShell').style.display = 'none';
    } else {
      const profile = (await shellProfiles()).find((p) => p.id === profileId);
      el('terminalHeaderShell').textContent = profile ? profile.name : profileId;
      el('terminalHeaderShell').style.display = '';
    }
  } catch {
    el('terminalHeaderShell').style.display = 'none';
  }
}

// Terminal lifecycle (createTerminalEntry, destroySession, showSession, setupDragAndDrop) → terminal-manager.js

export async function unarchiveSessionBeforeOpen(session: AppSession): Promise<boolean> {
  if (!session.archived) return true;

  const displayName = cleanDisplayName(session.name || session.aiTitle || session.summary) || 'This session';
  if (!confirmOnTarget(`“${displayName}” is archived.\n\nUnarchive it and open it?`)) return false;
  return unarchiveSession(session);
}

/** Take a session out of the archive; false when it could not be (already said). */
export async function unarchiveSession(session: AppSession): Promise<boolean> {
  const result = await window.api.archiveSession(session.sessionId, 0);
  if (result?.error) {
    alertOnTarget(result.error);
    return false;
  }
  session.archived = 0;
  await loadProjects();
  return true;
}

/** The options a session is resumed with: those it is given, or the defaults of its folder, and the CLI that wrote it. */
async function resumeOptionsOf(session: AppSession, customOptions?: Rec | null): Promise<Rec> {
  const options: Rec = { ...(customOptions || (await launchDialogs.sessionLaunch.resolveDefaultSessionOptions({ projectPath: inFolder(session).projectPath }))) };
  // Which CLI to resume with. Main re-reads this from the cached row and only
  // trusts the hint for sessions it has never indexed.
  if (session.runtime) options.runtime = session.runtime;
  return options;
}

/** The launch main kept of a session it spawned (get-session-launch): its options, whole. Undefined when it kept none, or could not be asked. */
async function launchKeptByMain(sessionId: string): Promise<{ options: Rec | null } | undefined> {
  try {
    return (await window.api.getSessionLaunch(sessionId)) || undefined;
  } catch {
    return undefined;
  }
}

/**
 * What `session` was started with, for as long as it has no transcript: the last start of it, whichever window made
 * it. Main keeps the options of every start of a new session it spawns, whole (the first prompt, the fork source, the
 * worktree), and the newest is the one asked for: a window that did not start the session has no other (a pop-out, a
 * session moved here, a project window, a row that the lists took away, the main window after a reload), and one that
 * did has a row that another window may have left behind (a session started again there with other options, and
 * brought back here). The row here is brought up to date with it. Main keeps them in its database, so a restart of the
 * app does not lose them. The row is the launch when it never started: main has no record of a start that did not go
 * through. Else the storage of the launches, which leaves out the options of one launch only. None for a session with
 * a transcript or a terminal, and for one that was never launched from the app.
 */
export async function launchOf(session: AppSession): Promise<PendingLaunch | undefined> {
  const pending = pendingSessions.get(session.sessionId);
  const own = pending?.launch;
  if ((own && !own.started) || session.messageCount || session.type === 'terminal') return own;
  const kept = await launchKeptByMain(session.sessionId);
  if (kept) {
    const launch = startedLaunch(kept.options);
    if (pending) pending.launch = launch;
    return launch;
  }
  const spec = readLaunchSpecs()[session.sessionId];
  return own ?? (spec ? startedLaunch(spec.options) : undefined);
}

/**
 * Asks main to open the terminal of a session. A new session that has its `launch` is started again with the options
 * of that launch: as a new session when it never started, and else as main finds it (resumed when it has a
 * transcript by now, a new one when it has none). Any other session is resumed, with the defaults of its folder.
 */
async function openTerminalOf(session: AppSession, launch: PendingLaunch | undefined, picked?: Rec | null): Promise<OpenTerminalAnswer> {
  const { sessionId, projectPath } = session;
  if (launch) return window.api.openTerminal(sessionId, projectPath, !launch.started, relaunchOptions(launch.options, picked));
  return window.api.openTerminal(sessionId, projectPath, false, await resumeOptionsOf(session, picked));
}

/**
 * The options a new session is started with again: those of its launch, and over them the ones just picked
 * (Resume with options), so it is filed, forked and planned as it was and keeps what the user chose.
 */
function relaunchOptions(launched: Rec | null, picked?: Rec | null): Rec | null {
  return picked ? { ...launched, ...picked } : launched;
}

/**
 * A session that had died, started again: its pending entry is no longer dead, and keeps what it was started with
 * this time (its launch, and over it the options picked), as one that main has spawned.
 */
function startedAgain(pending: PendingSession | undefined, picked?: Rec | null): void {
  if (!pending) return;
  pending.exited = false;
  if (pending.launch) pending.launch = startedLaunch(relaunchOptions(pending.launch.options, picked));
}

/** How a session is opened: `showFailure` false when the one who asks says itself why it could not start, `isShown` false for one that starts where it does not take the place of what is on screen. */
export interface OpenHow {
  showFailure?: boolean;
  isShown?: boolean;
}

/** What was started comes in front of what is on screen, unless who asked says not to. */
function bringForward(sessionId: string, how: OpenHow | undefined): void {
  if (how?.isShown !== false) showSession(sessionId);
}

/**
 * Open a session's terminal, starting the session when it is not running:
 * what a Resume button does. A click on a session goes through selectSession
 * (stopped-session.js). Returns main's answer when it could not start.
 */
async function openSessionNow(session: AppSession, customOptions?: Rec | null, how?: OpenHow): Promise<OpenTerminalAnswer | undefined> {
  if (!(await unarchiveSessionBeforeOpen(session))) return;

  const { sessionId } = session;

  // If already open, handle closed-session cleanup or just show it
  const open = openSessions.get(sessionId);
  if (open) {
    if (open.closed) {
      destroySession(sessionId, {
        forgetPersisted: session.type !== 'terminal',
        preserveHistory: true,
      });
    } else {
      showSession(sessionId);
      return;
    }
  }

  if (session.type === 'terminal') {
    await launchDialogs.sessionLaunch.openRawTerminalSession(inFolder(session));
    void pollActiveSessions();
    return;
  }

  // Create new terminal entry (hidden until showSession)
  const entry = createTerminalEntry(session);

  // Open terminal in main process
  const pending = pendingSessions.get(sessionId);
  const result = await answerOfStart(async () => openTerminalOf(session, await launchOf(session), customOptions));
  replayHooks.endTerminalReplay(entry, result);
  if (!result.ok) {
    startFailed(sessionId, entry, result, { show: how?.showFailure !== false, onFailed: undefined });
    return result;
  }
  setSessionMcpActive(sessionId, !!result.mcpActive);
  if (result.ideLost) ideLostSessions.add(sessionId);
  else ideLostSessions.delete(sessionId);
  updateTerminalHeader();

  startedAgain(pending, customOptions);

  bringForward(sessionId, how);
  void pollActiveSessions();
}

/** openSession's signature, for its wrappers. */
export type OpenSessionFn = (session: AppSession, customOptions?: Rec | null, how?: OpenHow) => Promise<OpenTerminalAnswer | undefined>;

// openSession as the page calls it: the detached sidebar's press first brings
// the main window forward, and a project window relays it to the main window
// (wrapOpenSession; in a test's world, an assignment to the page global: replaceable.ts).
const openSessionChain = replaceable<OpenSessionFn>((...args) => withReveal('openSession', openSessionNow)(...args));

/** Open a session's terminal (through its wrappers: wrapOpenSession). */
export function openSession(session: AppSession, customOptions?: Rec | null, how?: OpenHow): Promise<OpenTerminalAnswer | undefined> {
  return how ? openSessionChain.call(session, customOptions, how) : openSessionChain.call(session, customOptions);
}

/** Wraps openSession: from now on every caller goes through `wrap(current)`. */
export function wrapOpenSession(wrap: (current: OpenSessionFn) => OpenSessionFn): void {
  openSessionChain.wrap(wrap);
}

/** The current functions of the two chains (what a window that replaces them left in place), for the page globals of the tests. */
export function sessionOpeners(): { launchNewSession: LaunchNewSessionFn; openSession: OpenSessionFn } {
  return { launchNewSession: launchNewSessionChain.current(), openSession: openSessionChain.current() };
}

/** This module's functions by name, for the tests' page globals (testing/page-names/app/shell/install.ts); nothing publishes them in the app. */
export const globals = {
  openNewSession,
  showTerminalHeader,
  unarchiveSession,
};

/** Refits what a resize of the window changed: every terminal of the grid, or the one in front. */
function refitTerminals(): void {
  if (app.gridViewActive) {
    for (const entry of openSessions.values()) {
      fitAndScroll(entry);
    }
    return;
  }
  const entry = app.activeSessionId ? openSessions.get(app.activeSessionId) : undefined;
  if (entry) safeFit(entry);
}

/** A drag of the window's edge sends a resize per frame, and every refit tells the process its new size: at most one in this time. */
const RESIZE_REFIT_MS = 100;

/** Runs the statements of app.js's lines 1162-1361 that are not declarations: the window resize listener. */
export function startOpenSession(): void {
  // Handle window resize
  // Registered after the bridge existed: a resize of the sidebar's window is heard too, as before.
  listenOnBothWindows('window', 'resize', throttled(refitTerminals, RESIZE_REFIT_MS));
}
