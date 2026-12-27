// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Split: a new session beside this one ---
// Split never shows the same session twice: it starts a new session in the
// same folder, project and track, and puts it in a pane beside it. What it
// starts is the split's `kind` (splitKindItems lists them in the menus):
// like this session (the default: what it was launched with, its CLI, model,
// permissions…; a plain terminal splits into a new terminal), another CLI with
// the folder's defaults, a plain terminal (in the session's folder, or in another
// one of its project), or a CLI set up in the New session form ("configure…").
//
// What each session was launched with is remembered here, through a one-line
// hook in launchNewSession (app/shell/open-session.ts): sessionLaunchSpecs.v1, at most 200, the
// newest kept. Options that belong to one launch only (a new worktree, a fork,
// a resume, a schedule's, a first prompt, a plan item) are never repeated. With
// nothing remembered (a session from before, or launched elsewhere), the
// folder's defaults and the session's CLI are used.
//
// `place(newId)` puts the new pane: by default in the Session tab's layout
// (placeTileSplit, tile-view); the overview's dock passes its own, and then
// `scope` is not used.
//
// Formerly the classic script session-split.js (its names are page globals only in the tests' worlds:
// testing/page-names/views/split/session-split.ts). What it used as page globals it imports (R23): the app's state
// from app/shell/state.ts, the launchers and dialogs, the tile view, the
// session window's menu items and the utils. launchNewSession is the shell's chain
// (a session window wraps it). splitSession and splitSessionWithConfiguration call
// each other, and the menus call splitSession, through `calls` (a test replaces
// one by assigning its name: testing/page-names), as the classic script did
// through the page globals.
import * as SessionConfig from '../../../../shared/src/session-config';
import { launchNewSession } from '../../app/shell/open-session';
import { openSessions, projectWindow, sessionMap } from '../../app/shell/state';
import { ICONS } from '../../ui/icons';
import { LAUNCH_CLIS, cliIconClass, harnessIcon, harnessLabel, menuClis } from '../../ui/utils';
import { showNewSessionDialog } from '../dialogs/dialogs';
import { launchTerminalSession, resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { isSessionOverviewOpen, scheduleOverviewRefresh } from '../overview/overview';
import { keepInOverviewSearch } from '../overview/panel';
import { projectHelpers } from '../projects/helpers-island';
import type { PSession } from '../projects/types';
import { terminalFolders } from '../projects/terminal-folders';
import { sessionWindowMenuItems } from '../session-window/host';
import { withReveal } from '../sidebar/reveal';
import type { TileLayout } from '../tiles/tile-layout-model';
import { TILE_ICONS, placeTileSplit, tileState, tileStore } from '../tiles/tile-view';

/** Where a session runs: its folder, project and track. */
export interface LaunchTarget {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
}
/** Launch options as launchNewSession takes them (the New session form's). */
export type LaunchOptions = Record<string, unknown>;
/** What a session was launched with, and where. */
export interface LaunchSpec {
  project: LaunchTarget;
  options: LaunchOptions;
  savedAt: number;
}
/** What a split starts: null (like the session), a CLI with the folder's defaults, a terminal (`path`: in that folder, not the session's), or a CLI's form. */
export type SplitKind = null | { runtime: string } | { terminal: true; path?: string } | { runtime: string; configure: true };
/** The session a split starts from (a row of sessionMap, or an open terminal's). */
export type SplitSourceSession = PSession;
export interface SplitOptions {
  direction?: string;
  scope?: string;
  place?: ((newId: string) => void) | null;
  kind?: unknown;
}
export interface SplitConfigureOptions {
  direction?: string;
  scope?: string;
  place?: ((newId: string) => void) | null;
  runtime?: string;
}
/** A menu item as showContextMenu takes it. */
export interface SplitMenuItem {
  label?: string;
  hint?: string;
  icon?: string;
  muted?: boolean;
  sep?: boolean;
  splitItem?: boolean;
  submenu?: SplitMenuItem[];
  onClick?: () => unknown;
}

export const SESSION_LAUNCH_SPECS_KEY = 'sessionLaunchSpecs.v1';
export const SESSION_LAUNCH_SPECS_MAX = 200;
// Options of one launch only: a split never repeats them.
export const LAUNCH_SPEC_ONE_OFF = ['worktree', 'worktreeName', 'forkFrom', 'resumeExisting', 'scheduleId', 'unattended', 'initialPrompt', 'planItem', 'launch', 'continueFrom'];

export const isLaunchSpecObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** Anything but null and undefined, whose members can be read (whatever it is). */
const hasMembers = (value: unknown): value is Partial<Record<string, unknown>> => value !== null && value !== undefined;

/** The functions that call each other (and the menus call) go through this table, at call time, so one a test replaced is the one that runs. */
const calls = { splitSession, splitSessionWithConfiguration };

/** The table of `calls`, for the tests' page names (splitSession and splitSessionWithConfiguration as accessors over it). */
export const sessionSplitCalls = calls;

/** launchNewSession runs its chain (open-session.ts's hook: a session window sends its launches to the main window). */
const launchNewSessionNow: typeof launchNewSession = (...args) => launchNewSession(...args);

/** A project's or track's id; null when there is none. */
const idOf = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** Where a session goes: its folder, project and track, and nothing else of the object given. */
export function launchSpecTarget(place: unknown): LaunchTarget {
  const at = hasMembers(place) ? place : {};
  return {
    projectPath: typeof at.projectPath === 'string' ? at.projectPath : '',
    projectId: idOf(at.projectId),
    trackId: idOf(at.trackId),
  };
}

/** { id: { project, options, savedAt } }; unreadable or invalid storage reads as none. */
export function readLaunchSpecs(): Record<string, LaunchSpec> {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(SESSION_LAUNCH_SPECS_KEY) || 'null');
  } catch {
    return {};
  }
  if (!isLaunchSpecObject(saved) || !isLaunchSpecObject(saved.specs)) return {};
  const specs: Record<string, LaunchSpec> = {};
  for (const [id, spec] of Object.entries(saved.specs)) {
    if (!isLaunchSpecObject(spec) || !isLaunchSpecObject(spec.options)) continue;
    specs[id] = { project: launchSpecTarget(spec.project), options: spec.options, savedAt: Number(spec.savedAt) || 0 };
  }
  return specs;
}

export function writeLaunchSpecs(specs: Record<string, LaunchSpec>): void {
  try {
    localStorage.setItem(SESSION_LAUNCH_SPECS_KEY, JSON.stringify({ v: 1, specs }));
  } catch {}
}

/** A copy of launch options without those of one launch only. */
export function cleanLaunchSpec(options: unknown): LaunchOptions {
  const clean: LaunchOptions = { ...(isLaunchSpecObject(options) ? options : {}) };
  for (const key of LAUNCH_SPEC_ONE_OFF) delete clean[key];
  return clean;
}

/** launchNewSession's hook: what session `id` was launched with, and where. */
export function rememberLaunchSpec(id: unknown, project: unknown, options: unknown): void {
  if (typeof id !== 'string' || !id) return;
  const specs = readLaunchSpecs();
  specs[id] = { project: launchSpecTarget(project), options: cleanLaunchSpec(options), savedAt: Date.now() };
  const newest = Object.entries(specs)
    .sort((a, b) => b[1].savedAt - a[1].savedAt)
    .slice(0, SESSION_LAUNCH_SPECS_MAX);
  writeLaunchSpecs(Object.fromEntries(newest));
}

/** A session that changed id (Codex's real one, a fork) keeps what it was launched with. */
export function rekeyLaunchSpec(oldId: unknown, newId: unknown): void {
  if (typeof oldId !== 'string' || typeof newId !== 'string' || !oldId || !newId || oldId === newId) return;
  const specs = readLaunchSpecs();
  if (!specs[oldId]) return;
  specs[newId] = specs[oldId];
  delete specs[oldId];
  writeLaunchSpecs(specs);
}

/**
 * What a split of `session` launches: where the session is now (its folder,
 * project and track) and what it was launched with, or the folder's defaults
 * with its CLI. The project and track go in `project`, as for any launch.
 */
export async function splitSpecFor(session: SplitSourceSession): Promise<{ project: LaunchTarget; options: LaunchOptions }> {
  const spec = readLaunchSpecs()[session.sessionId];
  const project = launchSpecTarget(session);
  if (!project.projectPath && spec) project.projectPath = spec.project.projectPath;
  const source = spec ? spec.options : await resolveDefaultSessionOptions(project);
  const { projectId, trackId, ...options } = cleanLaunchSpec(source);
  void projectId;
  void trackId;
  options.runtime = session.runtime || options.runtime || 'claude';
  return { project, options };
}

export function splitSourceSession(id: unknown): SplitSourceSession | null {
  if (typeof id !== 'string' || !id) return null;
  return sessionMap().get(id) || openSessions.get(id)?.session || null;
}

export function defaultSplitPlace(targetId: string, { direction, scope }: { direction?: string; scope?: string }): (newId: string) => void {
  return (newId) => {
    placeTileSplit(targetId, newId, { direction, scope });
    // The Overview stays on screen: the new session gets a card only as a result of its search, if one is on.
    if (!isSessionOverviewOpen()) return;
    keepInOverviewSearch(newId);
    scheduleOverviewRefresh();
  };
}

/** The layouts of this window's page: the sidebar lists the sessions of each as one group (projects/split-groups.ts). */
export function splitLayouts(): TileLayout[] {
  return tileStore()
    .all()
    .filter((layout) => layout.scope === tileState.scope);
}

/** Where a split of `session` runs: its folder, project and track (the folder it was launched in when it has none). */
export function splitTargetFor(session: SplitSourceSession): LaunchTarget {
  const project = launchSpecTarget(session);
  const spec = readLaunchSpecs()[session.sessionId];
  if (!project.projectPath && spec) project.projectPath = spec.project.projectPath;
  return project;
}

const launchClis = (): readonly string[] => LAUNCH_CLIS;

/**
 * A split's kind as it can be used: null (like the session split), { runtime }
 * (that CLI with the folder's defaults), { terminal: true } (with the `path` of
 * another folder), or { runtime, configure: true } (the New session form).
 * Anything else is null.
 */
export function normalizeSplitKind(kind: unknown): SplitKind {
  if (!isLaunchSpecObject(kind)) return null;
  if (kind.terminal === true) return typeof kind.path === 'string' && kind.path ? { terminal: true, path: kind.path } : { terminal: true };
  const clis = launchClis();
  if (typeof kind.runtime !== 'string' || !clis.includes(kind.runtime)) return null;
  return kind.configure === true ? { runtime: kind.runtime, configure: true } : { runtime: kind.runtime };
}

/**
 * Starts a session beside `id` without taking the screen, then `place(newId)`.
 * `kind` says what it starts (normalizeSplitKind); a "configure…" one opens the
 * New session form, and what it starts is placed the same way. Resolves the
 * new id, or null when nothing was started (or the form is open).
 */
export async function splitSession(id: string, { direction = 'auto', scope = 'main', place, kind = null }: SplitOptions = {}): Promise<string | null> {
  const session = splitSourceSession(id);
  if (!session) return null;
  const chosen = normalizeSplitKind(kind);
  if (chosen && 'configure' in chosen) {
    await calls.splitSessionWithConfiguration(id, { direction, scope, place, runtime: chosen.runtime });
    return null;
  }
  let newId: unknown;
  if ((chosen && 'terminal' in chosen) || (!chosen && session.type === 'terminal')) {
    // By name it was the opener the page publishes (views/sidebar/reveal.ts): from the detached sidebar it brings the main window forward.
    const target = splitTargetFor(session);
    if (chosen && 'terminal' in chosen && chosen.path) target.projectPath = chosen.path;
    newId = await withReveal('launchTerminalSession', launchTerminalSession)(target, { show: false });
  } else if (chosen) {
    const project = splitTargetFor(session);
    const options: LaunchOptions = { ...(await resolveDefaultSessionOptions(project)) };
    delete options.projectId;
    delete options.trackId;
    options.runtime = (chosen as { runtime: string }).runtime;
    newId = await launchNewSessionNow(project, options, { focus: false });
  } else {
    const { project, options } = await splitSpecFor(session);
    newId = await launchNewSessionNow(project, options, { focus: false });
  }
  if (typeof newId !== 'string' || !newId) return null;
  (place || defaultSplitPlace(id, { direction, scope }))(newId);
  return newId;
}

/** The new session dialog's fields, filled with what the session was launched with. */
export function splitFormOverrides(runtime: string, options: LaunchOptions): LaunchOptions {
  const overrides: LaunchOptions = {};
  // A field the form does not take, or a value it refuses, is left to the folder default.
  for (const [key, value] of Object.entries(options)) {
    try {
      Object.assign(overrides, SessionConfig.normalizeOverrides(runtime, { [key]: value }));
    } catch {}
  }
  return overrides;
}

/**
 * A split's "configure…": the New session form for `runtime` (the session's
 * own CLI when left out); the session it starts goes beside `id`. For the
 * session's own CLI the form is filled in with what it was launched with; for
 * another, with the folder's defaults.
 */
export async function splitSessionWithConfiguration(id: string, { direction = 'auto', scope = 'main', place, runtime }: SplitConfigureOptions = {}): Promise<void> {
  const session = splitSourceSession(id);
  if (!session) return;
  const own = session.type !== 'terminal' ? session.runtime || 'claude' : null;
  const cli = runtime || own;
  if (!cli) {
    await calls.splitSession(id, { direction, scope, place });
    return;
  }
  const put = place || defaultSplitPlace(id, { direction, scope });
  let project: LaunchTarget;
  let overrides: LaunchOptions;
  if (cli === own) {
    const spec = await splitSpecFor(session);
    project = spec.project;
    // Like a plain split, it runs where the session runs unless a worktree is asked for.
    overrides = splitFormOverrides(String(spec.options.runtime), { ...spec.options, worktree: false });
  } else {
    project = splitTargetFor(session);
    overrides = splitFormOverrides(cli, { worktree: false });
  }
  await showNewSessionDialog(project, cli, {
    overrides,
    onStart: (chosen) =>
      Promise.resolve()
        .then(() => launchNewSessionNow(project, chosen, { focus: false }))
        .then((newId) => {
          if (typeof newId === 'string' && newId) put(newId);
        })
        .catch((err: unknown) => console.warn('[split] The configured split could not start:', err)),
  });
}

/**
 * The terminals a split can start: in the session's folder, then in the other
 * folders of its project, as in the project's New session menu. One row, without
 * a folder, for a session of no project or of a project with one folder.
 */
function splitTerminalItems(session: SplitSourceSession | null | undefined, start: (kind: SplitKind) => unknown): SplitMenuItem[] {
  const icon = ICONS.terminal(14);
  const here: SplitMenuItem = { label: 'Terminal', icon, onClick: () => start({ terminal: true }) };
  if (!session) return [here];
  let project: { root: string; folders?: { path: string }[] } | undefined;
  // The projects may not be there yet (a window that just opened): the session's own folder is.
  try {
    project = projectHelpers().projectForSession(session)?.project;
  } catch {
    project = undefined;
  }
  const folders = project ? terminalFolders(project, splitTargetFor(session).projectPath) : [];
  if (folders.length < 2) return [here];
  return folders.map(({ path, hint }, index) => (index === 0 ? { ...here, hint } : { label: 'Terminal', icon, hint, onClick: () => start({ terminal: true, path }) }));
}

/**
 * What a split can start, as menu items that call start(kind): "Like this
 * session", each CLI with the folder's defaults and Terminal in each folder of
 * the project, then each CLI's "configure…" (the New session form). The same in
 * every split menu and behind every Split button.
 */
export function splitKindItems(session: SplitSourceSession | null | undefined, start: (kind: SplitKind) => unknown): SplitMenuItem[] {
  const clis = menuClis();
  const label = (cli: string): string => harnessLabel(cli);
  const cliIcon = (cli: string): string => harnessIcon(cli, 14, cliIconClass(cli));
  const terminalIcon = ICONS.terminal(14);
  const isTerminal = session?.type === 'terminal';
  const own = isTerminal ? 'Terminal' : label(session?.runtime || 'claude');
  return [
    { label: 'Like this session', hint: own, icon: isTerminal ? terminalIcon : cliIcon(session?.runtime || 'claude'), onClick: () => start(null) },
    { sep: true },
    ...clis.map((cli) => ({ label: label(cli), icon: cliIcon(cli), onClick: () => start({ runtime: cli }) })),
    ...splitTerminalItems(session, start),
    { sep: true },
    ...clis.map((cli) => ({ label: `${label(cli)}, configure…`, muted: true, onClick: () => start({ runtime: cli, configure: true }) })),
  ];
}

/**
 * Split, Split right and Split down, each with what the split starts in a
 * submenu (splitKindItems), for a session's menu, then Open in new window.
 * Each item (its separator too) is marked `splitItem`: the Session Overview
 * puts its own in their place (session-overview-dock.js, session-overview.js).
 */
export function splitMenuItems(session: SplitSourceSession | null | undefined): SplitMenuItem[] {
  if (!session?.sessionId || session.archived) return [];
  // A project window has no splits (a window-mode difference, not a load order).
  if (projectWindow()) return [];
  const id = session.sessionId;
  // The layouts of the window the menu is in: the main window's, or a session window's own.
  const scope = tileState.scope;
  const icon = (name: 'split' | 'splitRight' | 'splitDown', size = 14): string => TILE_ICONS[name](size);
  const run = (label: string, start: () => unknown) => () =>
    Promise.resolve()
      .then(start)
      .catch((err: unknown) => console.warn(`[split] ${label} failed:`, err));
  const split = (label: string, direction: string): SplitMenuItem => ({
    label,
    icon: icon(direction === 'right' ? 'splitRight' : direction === 'down' ? 'splitDown' : 'split'),
    submenu: splitKindItems(session, (kind) => run(label, () => calls.splitSession(id, { direction, scope, kind }))()),
  });
  const items = [split('Split', 'auto'), split('Split right', 'right'), split('Split down', 'down')];
  // Open in new window, or Show window and Bring back (session-window-host.js).
  items.push(...sessionWindowMenuItems(session));
  return [...items, { sep: true }].map((item) => ({ ...item, splitItem: true }));
}
