// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view's page seams for vitest (src/renderer/views/worktrees/page-deps.ts) and the
// state the view reads (app/shell/state.ts): a test points a call at its stub, sets the session
// state, and puts everything back with resetWorktreesPage(). The jsdom tests used to stub these as
// window globals; the modules import them now.
import { app, sessionMap } from '../src/renderer/app/shell/state';
import { pageDeps, pageHas } from '../src/renderer/views/worktrees/page-deps';
import type { WtPageDeps, WtPageHas } from '../src/renderer/views/worktrees/page-deps';

const defaults: WtPageDeps = { ...pageDeps };
const defaultHas: WtPageHas = { ...pageHas };

/** Points a page call at a stand-in. */
export function pointPage<K extends keyof WtPageDeps>(name: K, fn: WtPageDeps[K]): void {
  (pageDeps as unknown as Record<string, unknown>)[name] = fn;
}

/** Says the page lacks (false) or has (true) one of the optional parts. */
export function pagePart(name: keyof WtPageHas, present: boolean): void {
  pageHas[name] = present;
}

/** The session state the view reads: running sessions by id, their records, the one on screen. */
export function setPageSessions(state: { active?: ReadonlySet<string> | null; sessions?: ReadonlyMap<string, unknown> | null; activeId?: string | null }): void {
  (app as unknown as Record<string, unknown>).activePtyIds = state.active === null ? undefined : state.active ? new Set(state.active) : app.activePtyIds;
  const map = sessionMap() as unknown as Map<string, unknown>;
  map.clear();
  if (state.sessions) for (const [id, session] of state.sessions) map.set(id, session);
  if (state.activeId !== undefined) app.activeSessionId = state.activeId;
}

/** Everything back as the modules made it. */
export function resetWorktreesPage(): void {
  Object.assign(pageDeps, defaults);
  for (const name of Object.keys(defaultHas) as (keyof WtPageHas)[]) {
    Object.defineProperty(pageHas, name, { value: defaultHas[name], writable: true, configurable: true, enumerable: true });
  }
  (app as unknown as Record<string, unknown>).activePtyIds = new Set<string>();
  sessionMap().clear();
  app.activeSessionId = null;
}

type Fn = (...args: unknown[]) => unknown;
const SEAM_CALLS: (keyof WtPageDeps)[] = [
  'launchNewSession',
  'showContextMenu', 'attachFolderAsk', 'showNewSessionDialog', 'launchTerminalSession', 'resolveDefaultSessionOptions',
  'launchTargetFor', 'setProjectTab', 'selectedProject', 'projectTab', 'projectGitView', 'setProjectGitView', 'showProjectTab',
  'renderOverview', 'gitTabState', 'gitGraphState', 'gitGraphSaveUiPrefs', 'gitDiffLines', 'fileIconHtml', 'knOpenImpact',
  'sessionTitle', 'sessionActivity', 'cliIcon',
];

/**
 * Points the seams at the functions a page (a jsdom window of testing/golden) has under the same name,
 * looked up when the view calls them, and the optional parts at what the page has: no
 * renderProjectGitGraphTab, no "Show in the Git Graph" row.
 */
export function pointWorktreesPageFrom(page: () => Record<string, unknown>): void {
  const win = new Proxy({} as Record<string, unknown>, { get: (_target, name: string) => page()[name] });
  for (const name of SEAM_CALLS) {
    const real = defaults[name] as unknown as Fn;
    (pageDeps as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => (typeof win[name] === 'function' ? (win[name] as Fn)(...args) : real(...args));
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
