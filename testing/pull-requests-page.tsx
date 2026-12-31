// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests and Actions views' page seams for the vitest golden tests
// (src/renderer/views/pull-requests/page-deps.ts, src/renderer/views/actions/page-deps.ts).
// These tests built a page (a jsdom window with stubs and the helpers the views borrow by
// name) and the views read it through window globals; the modules import those calls now.
// pointPageFrom(page) points every seam at the function the page (the window a test built, or
// the current global window) has under the same name, looked up when the view calls it (a test
// may add or remove one later), and sets the parts the page may lack from what it has. A seam the page lacks keeps its real implementation, except
// the ones the Actions view always did without (see ABSENT).
import { pageDeps as actionsDeps } from '../src/renderer/views/actions/page-deps';
import { pageDeps as prDeps, pageHas as prHas } from '../src/renderer/views/pull-requests/page-deps';
import type { PrPageHas } from '../src/renderer/views/pull-requests/page-has';
import { unchecked } from './stand-in';
import { byName, callable } from './must';
import { textOf } from '../shared/src/text-of';

type Rec = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;

/** The seams of one instance of the modules (a test may reset the module registry, which makes new ones). */
interface Seams {
  prDeps: object;
  actionsDeps: object;
  prHas: PrPageHas;
}
const defaultsOf = new WeakMap<object, { pr: Rec; actions: Rec; has: PrPageHas }>();

const PR_CALLS = ['showContextMenu', 'selectedProject', 'projectTab', 'projectGitView', 'pathBasename', 'fileIconHtml', 'openWebPagePanel', 'openActionsRun', 'gitGraphRepoList', 'gitGraphLoadRepositories', 'gitGraphSortRepositories', 'gitGraphState'] as const;
const ACTIONS_CALLS = [
  'showContextMenu',
  'selectedProject',
  'projectTab',
  'projectGitView',
  'setProjectGitView',
  'renderProjectGitWorkspace',
  'gitTabState',
  'gitGraphState',
  'openWebPagePanel',
  'prTabState',
  'prSavedRemote',
  'prSaveRemote',
  'prRelative',
  'prRepoPaths',
  'prSameSet',
  'prLoadRepositories',
  'prCloseFilterMenu',
  'prOpenCheckMenu',
] as const;

/** What the Actions view did when the page had no such function (the page the tests build has only some). */
const ABSENT: Record<string, Fn> = {
  prRelative: (iso) => (iso ? textOf(iso).slice(0, 10) : ''),
  prSavedRemote: () => null,
  prTabState: () => ({ selectedRepo: undefined }),
  gitTabState: () => ({ selectedRepo: undefined }),
  gitGraphState: () => ({ selectedRepo: undefined }),
  prRepoPaths: () => [],
  prSameSet: () => true,
  prLoadRepositories: () => Promise.resolve(),
  prCloseFilterMenu: () => undefined,
  // A page without the project helpers: the old by-name read gave undefined.
  selectedProject: () => undefined,
  openWebPagePanel: (options) => {
    const api: unknown = Reflect.get(window, 'api');
    const open: unknown = typeof api === 'object' && api !== null ? Reflect.get(api, 'openExternal') : undefined;
    if (open !== undefined) callable(open)(unchecked<{ url: string }>(options).url);
  },
};

/** Points the seams of `seams` at the functions of the page, and the parts of the page at what the page has. */
function point(page: () => Rec, seams: Seams): void {
  /** The page as it is now: a test may swap its window (the golden helpers do) between calls. */
  const win = new Proxy<Rec>({}, { get: (_target, name: string) => page()[name] });
  let defaults = defaultsOf.get(seams.prDeps);
  if (!defaults) {
    defaults = { pr: { ...seams.prDeps }, actions: { ...seams.actionsDeps }, has: { ...seams.prHas } };
    defaultsOf.set(seams.prDeps, defaults);
  }
  const { pr: prDefaults, actions: actionsDefaults } = defaults;
  byName(seams.prDeps).PICONS = (): unknown => win.PICONS ?? byName(globalThis).PICONS ?? {};
  for (const name of PR_CALLS) {
    const real = callable(prDefaults[name]);
    byName(seams.prDeps)[name] = (...args: unknown[]) => (typeof win[name] === 'function' ? callable(win[name])(...args) : real(...args));
  }
  for (const name of ACTIONS_CALLS) {
    const real = callable(actionsDefaults[name]);
    byName(seams.actionsDeps)[name] = (...args: unknown[]) => (typeof win[name] === 'function' ? callable(win[name])(...args) : (ABSENT[name] ?? real)(...args));
  }
  const part = (name: keyof PrPageHas, has: () => boolean) => Object.defineProperty(seams.prHas, name, { get: has, set: () => {}, configurable: true, enumerable: true });
  part('gitGraph', () => typeof win.gitGraphRepoList === 'function');
  part('openActionsRun', () => typeof win.openActionsRun === 'function');
  part('relativeTimes', () => typeof win.gitGraphFormatRelative === 'function');
  part('fileIcons', () => typeof win.fileIconHtml === 'function');
  part('gitDiffLines', () => typeof win.gitDiffLines === 'function');
  part('changeTree', () => typeof win.buildGitChangeTree === 'function' && typeof win.gitTreeRows === 'function');
}

/** Points the Pull Requests and Actions seams (the modules loaded now) at the page: the current global window unless given. */
export function pointPageFrom(page: () => Rec = () => byName(window)): void {
  point(page, { prDeps, actionsDeps, prHas });
}

/** The same for the modules a test loads after vi.resetModules() (the seams of the fresh instances). */
export async function pointFreshPageFrom(page: () => Rec = () => byName(window)): Promise<void> {
  const [pr, actions] = await Promise.all([import('../src/renderer/views/pull-requests/page-deps'), import('../src/renderer/views/actions/page-deps')]);
  point(page, { prDeps: pr.pageDeps, actionsDeps: actions.pageDeps, prHas: pr.pageHas });
}
