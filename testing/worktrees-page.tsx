// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view's page seams for vitest (src/renderer/views/worktrees/page-deps.ts) and the
// state the view reads (app/shell/state.ts): a test points a call at its stub, sets the session
// state, and puts everything back with resetWorktreesPage(). The jsdom tests used to stub these as
// window globals; the modules import them now.
import { app, sessionMap } from '../src/renderer/app/shell/state';
import { installBridge } from '../src/renderer/state/bridge';
import { pageDeps, pageHas } from '../src/renderer/views/worktrees/page-deps';
import type { WtPageDeps, WtPageHas } from '../src/renderer/views/worktrees/page-deps';

const defaults: WtPageDeps = { ...pageDeps };
const defaultHas: WtPageHas = { ...pageHas };

/** Points a page call at a stand-in. */
export function pointPage<K extends keyof WtPageDeps>(name: K, fn: WtPageDeps[K]): void {
  pageDeps[name] = fn;
}

/** Points a page call at a stand-in of a golden page, which takes and answers what the legacy page did, not what the seam says. */
export function pointPageLoosely(name: keyof WtPageDeps, fn: (...args: never[]) => unknown): void {
  Reflect.set(pageDeps, name, fn);
}

/** Says the page lacks (false) or has (true) one of the optional parts. */
export function pagePart(name: keyof WtPageHas, present: boolean): void {
  pageHas[name] = present;
}

/** The running sessions of a page: none at all for null, those given, or else those it had. */
function runningSessions(active: ReadonlySet<string> | null | undefined): Set<string> | undefined {
  if (active === null) return undefined;
  return active ? new Set(active) : app.activePtyIds;
}

/** The session state the view reads: running sessions by id, their records, the one on screen. */
export function setPageSessions(state: { active?: ReadonlySet<string> | null; sessions?: ReadonlyMap<string, Record<string, unknown>> | null; activeId?: string | null }): void {
  // Object.assign: a page without the running sessions has `undefined` there, which the state's type does not say.
  Object.assign(app, { activePtyIds: runningSessions(state.active) });
  const map = installBridge().state.sessionMap;
  map.clear();
  if (state.sessions) for (const [id, session] of state.sessions) map.set(id, session);
  if (state.activeId !== undefined) app.activeSessionId = state.activeId;
}

/** Everything back as the modules made it. */
export function resetWorktreesPage(): void {
  Object.assign(pageDeps, defaults);
  Object.defineProperties(pageHas, Object.getOwnPropertyDescriptors(defaultHas));
  app.activePtyIds = new Set<string>();
  sessionMap().clear();
  app.activeSessionId = null;
}

const SEAM_CALLS: (keyof WtPageDeps)[] = [
  'launchNewSession',
  'showContextMenu',
  'attachFolderAsk',
  'showNewSessionDialog',
  'launchTerminalSession',
  'resolveDefaultSessionOptions',
  'launchTargetFor',
  'setProjectTab',
  'selectedProject',
  'projectTab',
  'projectGitView',
  'setProjectGitView',
  'showProjectTab',
  'renderOverview',
  'gitTabState',
  'gitGraphState',
  'gitGraphSaveUiPrefs',
  'gitDiffLines',
  'fileIconHtml',
  'knOpenImpact',
  'sessionTitle',
  'sessionActivity',
  'cliIcon',
];

/**
 * Points the seams at the functions a page (a jsdom window of testing/golden) has under the same name,
 * looked up when the view calls them, and the optional parts at what the page has: no
 * renderProjectGitGraphTab, no "Show in the Git Graph" row.
 */
export function pointWorktreesPageFrom(page: () => Record<string, unknown>): void {
  const win = new Proxy<Record<string, unknown>>({}, { get: (_target, name: string) => page()[name] });
  for (const name of SEAM_CALLS) {
    const real = defaults[name];
    // Reflect: the page's function takes whatever the view passes it, which no type of the seam says.
    Reflect.set(pageDeps, name, (...args: unknown[]): unknown => {
      const stub = win[name];
      return typeof stub === 'function' ? Reflect.apply(stub, win, args) : Reflect.apply(real, undefined, args);
    });
  }
  const part = (name: keyof WtPageHas, has: () => boolean) => Object.defineProperty(pageHas, name, { get: has, set: () => {}, configurable: true, enumerable: true });
  part('gitGraph', () => typeof win.renderProjectGitGraphTab === 'function');
  part('impact', () => typeof win.knOpenImpact === 'function');
  part('gitTabState', () => typeof win.gitTabState === 'function');
  part('gitGraphState', () => typeof win.gitGraphState === 'function');
  part('gitGraphSaveUiPrefs', () => typeof win.gitGraphSaveUiPrefs === 'function');
  part('fileIcons', () => typeof win.fileIconHtml === 'function');
  part('gitDiffLines', () => typeof win.gitDiffLines === 'function');
}
