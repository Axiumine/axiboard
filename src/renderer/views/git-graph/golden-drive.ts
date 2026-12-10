// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The driver of the Git Graph tab's goldens: opens a scenario of
// golden-scenarios.ts on index.html with its classic scripts (the legacy view),
// or with the React island on top (react: true), draws the tab the way the Git
// workspace does, and runs the scenario's interactions, taking a snapshot
// after each: the tab's normalized HTML, whatever overlay is open (context
// menu, dialog, comparison, expanded file), the window.api calls of the view
// since the last snapshot, the stored gitGraph.* keys and the calls of the
// page stand-ins (the commit dialog, the terminal, the file viewers).
/// <reference types="node" />
import * as React from 'react';
import { createRequire } from 'node:module';
import * as repoTabsModule from '../worktrees/repo-tabs';
import { FICONS } from '../files-common/icons';
import { terminalBeforeScripts } from '../../terminal/legacy-page';
import { gitWorkspaceBeforeScripts } from '../git-workspace/legacy-page';
import { API, ASSETS, LINEAR, NOW, PROJECT, SCENARIOS, SHOP, graphOf, hashOf } from './golden-scenarios';
import type { GgProject } from './golden-scenarios';

const require = createRequire(import.meta.url);
const { installRepoTabs } = require('../../../../testing/repo-tabs-vm.js') as { installRepoTabs(context: unknown, tabs: unknown): unknown };
const { normalizeHtml } = require('../../../../testing/golden/index.js') as { normalizeHtml(node: Node, opts?: object): string };
// R20a: projectsUi, PICONS and the project helpers left projects-view.js for the islands bundle.
const { r20aIslandsScript } = require('../../../../testing/r20a-islands-classic.js') as { r20aIslandsScript(): string };
// R20b: the project page left projects-view.js and project-window.js for the islands bundle: published here once they are gone.
const { r20bInstallIslands } = require('../../../../testing/r20b-islands-classic.js') as { r20bInstallIslands(win: { eval(code: string): unknown }): void };
// What the tab asks of the page goes through page-deps.ts: the stand-ins and functions of the scenario's window are heard.
const { bindPageDeps, pageLacking } = require('../../../../testing/page-deps.js') as {
  bindPageDeps(deps: object, source?: () => unknown): () => void;
  pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
};

export type ApiResults = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;

/** The harness (testing/golden/index.js) as far as this driver uses it. */
export interface Golden {
  loadLegacy(opts: object): Promise<View>;
  renderReact(element: React.ReactElement, opts: object): Promise<View>;
}

/** The env of loadLegacy / renderReact: the page, its fake api, the interactions. */
export interface View {
  window: Window & Record<string, unknown>;
  document: Document;
  localStorage: { dump(): Record<string, string> };
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string | Element): Promise<unknown>;
  input(selector: string | Element, value: string): Promise<unknown>;
  change(selector: string | Element, value?: string): Promise<unknown>;
  keydown(selector: string | Element, key: string, init?: Record<string, unknown>): Promise<unknown>;
  dispatch(selector: string | Element, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Window & Record<string, unknown>) => unknown): Promise<unknown>;
  settle(): Promise<void>;
  unmount?(): Promise<void>;
  close(): void;
}

/** One step of a scenario: the tab and what is on top of it, then and there. */
export interface Snapshot {
  step: string;
  html: string;
  overlayHtml: string;
  calls: { method: string; args: unknown[] }[];
  stubCalls: unknown[];
  localStorage: Record<string, unknown>;
}

/** The body the tab is drawn into, as the page's git workspace gives it. */
export const ROOT = '#r12-git-root';
/** The api calls that are this view's (the page's own background ones are not). */
const OWN = /Git|git|FileExternally|writeClipboard|openExternal|openPath/;
/** What can sit on top of the tab. */
const OVERLAYS = ['.ctx-menu', '.gg-dialog-overlay', '.gg-confirm-overlay', '#gg-cmp-overlay', '#gg-diff-host', '.project-popover'];

let instance = 0;

/** The stand-ins of page functions the tab calls and this golden does not run for real. */
function installStandIns(win: Window & Record<string, unknown>, project: GgProject): void {
  const calls: unknown[] = [];
  const page = win as Record<string, unknown>;
  page.__ggStubCalls = calls;
  page.selectedProject = () => project;
  page.projectTab = () => 'git';
  // The commit dialog and the terminal, recorded by name.
  page.openCommitDialog = (...args: unknown[]) => { calls.push({ openCommitDialog: args }); };
  page.launchTerminalSession = (...args: unknown[]) => { calls.push({ launchTerminalSession: args }); };
  // CodeMirror's viewers (not loaded in jsdom): a marker with what they were asked to show.
  page.createUnifiedMergeViewer = (host: HTMLElement, before: string, after: string, path: string, opts: unknown) => {
    calls.push({ createUnifiedMergeViewer: [path, before, after, opts] });
    host.innerHTML = `<div class="viewer-stub" data-kind="diff" data-path="${path}"></div>`;
    return null;
  };
  page.createReadOnlyViewer = (host: HTMLElement, content: string, path: string) => {
    calls.push({ createReadOnlyViewer: [path, content] });
    host.innerHTML = `<div class="viewer-stub" data-kind="file" data-path="${path}"></div>`;
    return null;
  };
}

/** With the React side, the page's functions are also reachable as bare globals of the test's realm (as in a browser, where window is the global object). */
function exposePageFunctions(view: View): () => void {
  const win = view.window as unknown as Record<string, unknown>;
  const g = globalThis as unknown as Record<string, unknown>;
  const added: string[] = [];
  for (const name of Object.getOwnPropertyNames(win)) {
    if (name in g || typeof Object.getOwnPropertyDescriptor(win, name)?.value !== 'function') continue;
    Object.defineProperty(g, name, { configurable: true, enumerable: false, get: () => win[name] });
    added.push(name);
  }
  return () => { for (const name of added) delete g[name]; };
}

/** A ViewerPanel whose every method does nothing. */
class InertViewerPanel {
  constructor() {
    return new Proxy(this, { get: (target, key) => (key in target ? (target as unknown as Record<PropertyKey, unknown>)[key] : () => undefined) });
  }
}

/**
 * The page of a scenario with the tab drawn: index.html with its classic
 * scripts, the git workspace's and the repository tabs' helpers installed, the
 * page stand-ins, then renderProjectGitWorkspace into a fresh body. With
 * `react: true` the Git Graph island is installed over the legacy tab first.
 */
export async function openView(golden: Golden, scenario: string, { react = false }: { react?: boolean } = {}): Promise<View> {
  const spec = SCENARIOS[scenario];
  if (!spec) throw new Error(`no scenario ${scenario}`);
  const project = spec.project ?? PROJECT;
  const results = typeof spec.results === 'function' ? spec.results() : spec.results;
  const workspace = await gitWorkspaceBeforeScripts();
  const terminals = terminalBeforeScripts();
  const view = await golden.loadLegacy({
    page: 'index',
    results,
    localStorage: spec.localStorage ?? {},
    time: NOW,
    onScriptError: 'collect',
    beforeScripts: (env: { window: unknown }) => {
      // The terminals' globals (RF5), as islands-index.js installs them before the page's scripts.
      terminals(env);
      // The shell (app/shell/core.ts) makes the plan panel's ViewerPanel at load; the viewer is an island since R4 and
      // the Git Graph never uses it: an inert stand-in lets the shell start as on the page.
      (env.window as unknown as Record<string, unknown>).ViewerPanel = InertViewerPanel;
      workspace(env);
      installRepoTabs(env.window, repoTabsModule);
      (env.window as { eval(code: string): unknown }).eval(r20aIslandsScript());
      r20bInstallIslands(env.window as { eval(code: string): unknown });
      // R13a: FICONS left project-files-view.js; on the page installProjectFilesTab publishes it.
      (env.window as unknown as Record<string, unknown>).FICONS = FICONS;
    },
  });
  installStandIns(view.window, project);
  let drive: View = view;
  let unexpose: (() => void) | null = null;
  if (react) {
    // renderReact installs the page's globals (window, document, the fake clock) for React.
    drive = await golden.renderReact(React.createElement(React.Fragment), { env: view, lexical: ['PICONS', 'FICONS', 'openCtxMenu', 'GG_COMPARE_MAX'] });
    const { installGitGraph } = await import('../../../../testing/page-names/views/git-graph/island');
    installGitGraph();
    // R12b: git-graph-{compare,dialogs,menus,settings}.js are gone from the page too.
    const { installGitGraphParts } = await import('../../../../testing/page-names/views/git-graph/parts-island');
    installGitGraphParts();
    const { pageDeps } = await import('./page-deps');
    // The legacy pages of these goldens have no knowledge links (project-knowledge-links.js): no items of theirs.
    bindPageDeps(pageDeps, pageLacking(() => drive.window, { knGitMenuItems: () => [] }));
    // On the page globalThis is window: give the test's globalThis the page's
    // functions, the island's included.
    unexpose = exposePageFunctions(drive);
  }
  if (unexpose) {
    const unmount = drive.unmount?.bind(drive);
    if (unmount) drive.unmount = async () => { unexpose?.(); await unmount(); };
  }
  drive.fake.take();
  await drive.run((win) => {
    const doc = win.document as Document;
    const root = doc.createElement('div');
    root.id = ROOT.slice(1);
    doc.body.appendChild(root);
    (win.renderProjectGitWorkspace as Fn)(project, root);
  });
  for (let i = 0; i < 4; i++) await drive.settle();
  return drive;
}

// --- Snapshots ---

function storedPrefs(view: View): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(view.localStorage.dump())) {
    if (!key.startsWith('gitGraph.')) continue;
    try { out[key] = JSON.parse(value); } catch { out[key] = value; }
  }
  return out;
}

function overlayMarkup(view: View): string {
  const parts: string[] = [];
  for (const selector of OVERLAYS) {
    view.document.querySelectorAll(selector).forEach(el => parts.push(normalizeHtml(el)));
  }
  return parts.join('\n');
}

/** What the driver hands a scenario's script. */
export interface Driver {
  view: View;
  project: GgProject;
  snap(step: string): Promise<void>;
  click(selector: string | Element): Promise<unknown>;
  input(selector: string | Element, value: string): Promise<unknown>;
  change(selector: string | Element, value?: string): Promise<unknown>;
  key(key: string, init?: Record<string, unknown>, selector?: string | Element): Promise<unknown>;
  dispatch(selector: string | Element, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  rightClick(selector: string | Element): Promise<unknown>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  run(fn: (win: Window & Record<string, unknown>) => unknown): Promise<unknown>;
  setResult(method: string, result: unknown): void;
  /** Click the item of the open context menu with this label. */
  menuItem(label: string): Promise<unknown>;
  closeMenu(): Promise<unknown>;
  /** Make the table scroller report that it is scrolled to its end, and scroll it. */
  scrollToEnd(): Promise<unknown>;
  /** The selector of a row of the table (hash of an id, `tag:` for a repository's tag). */
  row(id: string, tag?: string): string;
}

type Step = (d: Driver) => Promise<void>;

const commitRow = (id: string, tag?: string) => `.gg-tbody .gg-row[data-gg-hash="${tag ? `${tag}:` : ''}${hashOf(id)}"]`;

export const STEPS: Record<string, Step> = {
  load: async (d) => { await d.snap('loaded'); },

  stashes: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-tbody .gg-row[data-gg-kind="stash"]');
    await d.snap('stash row opened');
    await d.key('h', { ctrlKey: true });
    await d.snap('scroll to head');
    await d.key('s', { ctrlKey: true });
    await d.key('s', { ctrlKey: true, shiftKey: true });
    await d.snap('scroll to stashes');
  },

  // The Uncommitted Changes open as the Changes of their repository; they
  // expand over the History and come back (Escape, or the same button), move
  // to a window of their own, and the branch they are on has its Pull.
  uncommitted: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-tbody .gg-row[data-gg-kind="uncommitted"]');
    await d.snap('uncommitted opened');
    await d.click('#gg-uncommitted-max');
    await d.snap('expanded over the History');
    await d.key('Escape');
    await d.snap('back among the commits');
    await d.click('#gg-uncommitted-max');
    await d.click('#gg-uncommitted-max');
    await d.snap('expanded and back with its button');
    await d.key('Escape');
    await d.snap('closed');
    await d.click('.gg-tbody .gg-row[data-gg-kind="uncommitted"]');
    d.setResult('openGitChangesWindow', () => Promise.resolve(true));
    await d.click('#gg-uncommitted-window');
    await d.snap('moved to a window of its own');
    d.setResult('runGitGraphAction', () => Promise.resolve({ ok: true, branch: 'main', upstream: 'origin/main' }));
    await d.click('.gg-head-pull');
    await d.snap('pulled');
  },

  errorRetry: async (d) => {
    await d.snap('error');
    d.setResult('getProjectGitGraph', graphOf(LINEAR));
    await d.click('#gg-retry');
    await d.snap('after retry');
  },

  multi: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-repo-name[data-index="1"]');
    await d.snap('only the api');
    await d.click('.gg-repo-check[data-index="0"]');
    await d.snap('shop added again');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('api taken away');
  },

  multiThree: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-repo-check[data-index="2"]');
    await d.snap('assets taken away');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('back to one');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('api again');
  },

  sliceError: async (d) => {
    await d.snap('one repository failed');
    d.setResult('getProjectGitGraph', (projectId: string, path: string, query: { skip?: number; limit?: number }) =>
      graphOf(path === API ? [] : LINEAR)(projectId, path, query));
    await d.click('.gg-slice-retry');
    await d.snap('after retry');
  },

  multiToggle: async (d) => {
    await d.snap('one repository');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('two repositories');
    await d.click('.gg-repo-check[data-index="2"]');
    await d.snap('three repositories');
    await d.click('.gg-repo-name[data-index="2"]');
    await d.snap('only the assets');
  },

  multiDetails: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('a9', 'r1'));
    await d.snap('api commit opened');
    await d.click('.gg-details .gg-link[data-gg-hash]');
    await d.snap('parent opened');
    await d.key('Escape');
    await d.snap('closed');
    await d.click(commitRow('a1', 'r0'));
    await d.key('ArrowDown');
    await d.snap('arrow down in the shop');
  },

  multiBranches: async (d) => {
    await d.click('#gg-branches-btn');
    await d.snap('menu open');
    await d.click(`.gg-branches-section-actions button[data-section-act="none"][data-repo="${API}"]`);
    await d.snap('api none');
    await d.click('.gg-branches-tab[data-tab="tags"]');
    await d.snap('tags tab');
    await d.click('.gg-branches-actions button[data-act="none"]');
    await d.snap('every section none');
  },

  details: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('e1'));
    await d.snap('opened');
    await d.click('.gg-details [data-view="list"]');
    await d.snap('list');
    await d.click('.gg-details [data-view="tree"]');
    await d.click('.gg-details .gg-tree-folder');
    await d.snap('folder collapsed');
    await d.click('.gg-details .gg-tree-folder');
    await d.snap('folder expanded');
    await d.click('#gg-details-close');
    await d.snap('closed by the x');
    await d.click(commitRow('d1'));
    await d.snap('another opened');
    await d.click(commitRow('d1'));
    await d.snap('closed by the same row');
    await d.click(commitRow('f2'));
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  detailsDocked: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('e1'));
    await d.snap('docked');
    await d.click('#gg-details-docked [data-view="tree"]');
    await d.snap('tree');
    await d.key('Escape');
    await d.snap('closed');
  },

  detailsError: async (d) => {
    await d.click(commitRow('a1'));
    await d.snap('error in the record');
  },

  detailsRich: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('b2'));
    await d.snap('opened');
  },

  fileOpen: async (d) => {
    await d.click(commitRow('a1'));
    await d.snap('opened');
    await d.click('.gg-file-row[data-gg-file-path="src/cart/total.js"]');
    await d.snap('file opened');
    await d.click('#gg-file-expand');
    await d.snap('file expanded');
    await d.key('Escape');
    await d.snap('expanded closed by escape');
    await d.click('#gg-file-window');
    await d.snap('file in a window');
    await d.rightClick('.gg-file-row[data-gg-file-path="src/cart/view.js"]');
    await d.snap('file menu');
    await d.menuItem('View File at this Revision');
    await d.snap('file at revision');
    await d.click('.gg-file-row[data-gg-file-path="docs/new name.md"]');
    await d.snap('renamed file');
    await d.click('#gg-file-close');
    await d.snap('file closed');
  },

  arrows: async (d) => {
    await d.click(commitRow('e1'));
    await d.snap('opened');
    await d.key('ArrowDown');
    await d.snap('down, same branch');
    await d.key('ArrowDown');
    await d.snap('down again');
    await d.key('ArrowUp');
    await d.snap('up');
    await d.key('ArrowDown', { shiftKey: true });
    await d.snap('down, other branch of a plain commit');
    await d.key('ArrowDown', { ctrlKey: true });
    await d.snap('ctrl+arrow left alone');
    await d.click(commitRow('e1'));
    await d.key('ArrowDown', { shiftKey: true });
    await d.snap('merge commit, down to the other parent');
    await d.key('ArrowDown');
    await d.key('ArrowUp');
    await d.snap('down and up on the feature branch');
    await d.key('ArrowUp', { shiftKey: true });
    await d.snap('shift+up');
    await d.key('Escape');
    await d.key('ArrowDown');
    await d.snap('closed: arrows scroll the table');
  },

  find: async (d) => {
    await d.key('f', { ctrlKey: true });
    await d.snap('find open');
    await d.input('#gg-find-input', 'the');
    await d.snap('typed the');
    await d.click('#gg-find-next');
    await d.snap('next');
    await d.click('#gg-find-prev');
    await d.snap('previous');
    await d.key('Enter', {}, '#gg-find-input');
    await d.key('Enter', { shiftKey: true }, '#gg-find-input');
    await d.snap('enter and shift+enter');
    await d.input('#gg-find-input', 'Grace');
    await d.snap('by author');
    await d.input('#gg-find-input', 'GRACE');
    await d.click('#gg-find-case');
    await d.snap('case sensitive');
    await d.input('#gg-find-input', 'nothing like this');
    await d.snap('no match');
    await d.click('#gg-find-close');
    await d.snap('closed by the x');
    await d.click('#gg-find-btn');
    await d.snap('open by the toolbar button');
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  findDetails: async (d) => {
    await d.click('#gg-find-btn');
    await d.click('#gg-find-open-details');
    await d.input('#gg-find-input', 'catalog');
    await d.snap('match opens its record');
    await d.key('Escape');
    await d.snap('escape closes the record first');
    await d.key('Escape');
    await d.snap('then the widget');
  },

  loadMore: async (d) => {
    await d.snap('first page');
    await d.scrollToEnd();
    await d.snap('second page');
    await d.scrollToEnd();
    await d.snap('last page');
    await d.scrollToEnd();
    await d.snap('nothing more to load');
  },

  loadMoreButton: async (d) => {
    await d.snap('first page');
    await d.scrollToEnd();
    await d.snap('scrolling does not load');
    await d.click('#gg-load-more');
    await d.snap('second page');
    await d.click('#gg-load-more');
    await d.snap('last page');
  },

  loadMoreMulti: async (d) => {
    await d.snap('first page');
    await d.click('#gg-load-more');
    await d.snap('more of the api');
  },

  refresh: async (d) => {
    await d.snap('loaded');
    await d.emit('onGitGraphRepoChanged', SHOP, { workingTree: true });
    await d.snap('working tree changed');
    await d.emit('onGitGraphRepoChanged', SHOP, {});
    await d.snap('branches changed');
    await d.emit('onGitGraphRepoChanged', ASSETS, { workingTree: true });
    await d.snap('another folder');
    await d.click('#gg-refresh-btn');
    await d.snap('refresh button');
  },

  refreshMulti: async (d) => {
    await d.snap('loaded');
    await d.emit('onGitGraphRepoChanged', API, { workingTree: true });
    await d.snap('api working tree changed');
    await d.emit('onGitGraphRepoChanged', SHOP, {});
    await d.snap('shop changed');
    await d.emit('onGitGraphRepoChanged', ASSETS, {});
    await d.snap('assets not shown');
  },

  stale: async (d) => {
    await d.snap('loaded');
    await d.run(win => (win.gitGraphMarkStale as Fn)('p1'));
    await d.run(win => (win.renderProjectGitWorkspace as Fn)(d.project, win.document.querySelector(ROOT)));
    await d.snap('drawn again, read again');
    await d.run(win => (win.gitGraphRefreshAfterCommit as Fn)('p1'));
    await d.snap('refreshed after a commit');
    await d.run(win => (win.gitGraphMarkStale as Fn)('p9'));
    await d.run(win => (win.gitGraphRefreshAfterCommit as Fn)('p9'));
    await d.snap('another project ignored');
  },

  contextMenus: async (d) => {
    await d.snap('loaded');
    await d.rightClick(commitRow('c3'));
    await d.snap('commit menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-local[data-gg-ref-name="main"]');
    await d.snap('local branch menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-combined');
    await d.snap('remote half of a combined pill');
    await d.closeMenu();
    await d.rightClick('.gg-pill-remote:not(.gg-pill-combined)');
    await d.snap('remote branch menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-tag');
    await d.snap('tag menu');
    await d.closeMenu();
    await d.rightClick('.gg-stash-badge');
    await d.snap('stash menu');
    await d.closeMenu();
    await d.rightClick('.gg-row[data-gg-kind="uncommitted"]');
    await d.snap('uncommitted menu');
    await d.closeMenu();
    await d.rightClick('#gg-thead');
    await d.snap('column header menu');
    await d.closeMenu();
    await d.click(commitRow('c3'));
    await d.rightClick('.gg-details .gg-link[data-gg-hash]');
    await d.snap('link menu');
    await d.closeMenu();
    await d.rightClick('.gg-file-row');
    await d.snap('file menu');
    await d.menuItem('View Diff');
    await d.snap('view diff');
  },

  selection: async (d) => {
    await d.click('#gg-select-menu-btn');
    await d.snap('selection menu');
    await d.menuItem('Enable Selection');
    await d.snap('selection on');
    await d.click(`${commitRow('d1')} .gg-select-box`);
    await d.snap('one ticked');
    await d.click(`${commitRow('b1')} .gg-select-box`);
    await d.snap('two ticked');
    await d.click('#gg-select-menu-btn');
    await d.snap('menu with a selection');
    await d.menuItem('Invert Selection');
    await d.snap('inverted');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Deselect All');
    await d.snap('deselected');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Select All');
    await d.snap('all ticked');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Cancel Selection');
    await d.snap('selection off');
  },

  compare: async (d) => {
    await d.click(commitRow('e1'));
    await d.dispatch(commitRow('b1'), 'click', { ctrlKey: true }, 'MouseEvent');
    await d.snap('ctrl+click compares');
    await d.key('Escape');
    await d.snap('popup closed');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Enable Selection');
    await d.click(`${commitRow('d1')} .gg-select-box`);
    await d.click(`${commitRow('b1')} .gg-select-box`);
    await d.click('#gg-compare-btn');
    await d.snap('compare button');
    await d.key('Escape');
    await d.click('#gg-compare-window-btn');
    await d.snap('compare in a window');
  },

  columnHeader: async (d) => {
    await d.rightClick('#gg-thead');
    await d.snap('menu');
    await d.menuItem('Author');
    await d.snap('author hidden');
    await d.rightClick('#gg-thead');
    await d.menuItem('Order: Topological');
    await d.snap('topological order');
    await d.rightClick('#gg-thead');
    await d.menuItem('Date');
    await d.snap('date hidden');
  },

  branchesMenu: async (d) => {
    await d.click('#gg-branches-btn');
    await d.snap('menu open');
    await d.input('#gg-branches-filter', 'feature');
    await d.snap('filtered');
    await d.input('#gg-branches-filter', '');
    await d.click('#gg-branches-sort');
    await d.snap('sorted Z to A');
    await d.click('.gg-branches-list input[data-name="develop"]');
    await d.snap('develop unchecked');
    await d.click('.gg-branches-actions button[data-act="invert"]');
    await d.snap('inverted');
    await d.click('#gg-show-remote');
    await d.snap('remote hidden');
    await d.click('.gg-branches-tab[data-tab="tags"]');
    await d.snap('tags tab');
    await d.click('.gg-branches-actions button[data-act="all"]');
    await d.snap('all tags');
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  settings: async (d) => {
    await d.click('#gg-settings-btn');
    await d.snap('drawer open');
    await d.click('#gg-settings-btn');
    await d.snap('drawer closed');
  },

  fetchProgress: async (d) => {
    await d.snap('loaded');
    let release: (value: unknown) => void = () => undefined;
    d.setResult('runGitGraphAction', () => new Promise((resolve) => { release = resolve; }));
    await d.click('#gg-fetch-btn');
    await d.snap('running');
    await d.emit('onGitGraphActionProgress', { folderPath: SHOP, actionId: 'fetchAllRemotes', text: 'Receiving objects: 40%' });
    await d.snap('progress text');
    await d.emit('onGitGraphActionProgress', { folderPath: ASSETS, actionId: 'fetchAllRemotes', text: 'not mine' });
    await d.click('.gg-progress-cancel');
    await d.snap('cancelled');
    release({ ok: true });
    await d.view.settle();
    await d.snap('done, read again');
    d.setResult('runGitGraphAction', () => Promise.resolve({ ok: false, error: 'fatal: unable to access <origin>' }));
    await d.click('#gg-fetch-btn');
    await d.snap('failed');
  },

  commitButton: async (d) => {
    await d.snap('loaded');
    await d.click('#gg-commit-btn');
    await d.snap('commit dialog asked for');
    await d.click('#gg-terminal-btn');
    await d.snap('terminal asked for');
  },

  doubleClick: async (d) => {
    await d.dispatch(commitRow('d4'), 'dblclick', {}, 'MouseEvent');
    await d.snap('checkout dialog');
    await d.key('Escape');
    await d.snap('dialog closed');
    await d.dispatch('.gg-pill-local[data-gg-ref-name="feature/wishlist"]', 'dblclick', {}, 'MouseEvent');
    await d.snap('branch checked out');
    await d.dispatch('.gg-pill-combined', 'dblclick', {}, 'MouseEvent');
    await d.snap('combined pill checks out the local branch');
    await d.dispatch('.gg-pill-remote:not(.gg-pill-combined)', 'dblclick', {}, 'MouseEvent');
    await d.snap('lone remote pill does nothing');
  },

  columnResize: async (d) => {
    await d.snap('loaded');
    await d.dispatch('.gg-col-resizer[data-col="author"]', 'pointerdown', { clientX: 0 }, 'MouseEvent');
    await d.run(win => win.document.dispatchEvent(new (win.MouseEvent as typeof MouseEvent)('pointermove', { clientX: 120, bubbles: true })));
    await d.run(win => win.document.dispatchEvent(new (win.MouseEvent as typeof MouseEvent)('pointerup', { bubbles: true })));
    await d.snap('author column widened');
  },
};

/** Runs a scenario's interactions on `view` and returns the snapshots they took, in order. */
export async function drive(view: View, name: string): Promise<Snapshot[]> {
  const spec = SCENARIOS[name];
  if (!spec) throw new Error(`no scenario ${name}`);
  const project = spec.project ?? PROJECT;
  const script = STEPS[spec.steps];
  if (!script) throw new Error(`no steps ${spec.steps}`);
  const out: Snapshot[] = [];
  const nodeOf = (win: Window & Record<string, unknown>) => win.document.querySelector(ROOT);
  const snap = async (step: string) => {
    for (let i = 0; i < 2; i++) await view.settle();
    const stubs = (view.window.__ggStubCalls as unknown[]) ?? [];
    out.push({
      step,
      html: view.html(ROOT),
      overlayHtml: overlayMarkup(view),
      calls: view.fake.take().filter(call => OWN.test(call.method)),
      stubCalls: JSON.parse(JSON.stringify(stubs.splice(0))),
      localStorage: storedPrefs(view),
    });
  };
  const withEl = (selector: string | Element): string | Element => selector;
  const driver: Driver = {
    view, project, snap,
    click: s => view.click(withEl(s)),
    input: (s, v) => view.input(withEl(s), v),
    change: (s, v) => view.change(withEl(s), v),
    key: (key, init, selector = 'body') => view.keydown(selector, key, init),
    dispatch: (s, type, init, ctor) => view.dispatch(withEl(s), type, init, ctor),
    rightClick: s => view.dispatch(withEl(s), 'contextmenu', { clientX: 40, clientY: 60 }, 'MouseEvent'),
    tick: ms => view.tick(ms),
    emit: (method, ...args) => view.emit(method, ...args),
    run: fn => view.run(fn),
    setResult: (method, result) => view.fake.setResult(method, result),
    menuItem: async (label) => {
      const items = [...view.document.querySelectorAll<HTMLElement>('.ctx-menu .ctx-item')];
      const item = items.find(el => el.querySelector('.ctx-label')?.textContent === label);
      if (!item) throw new Error(`no menu item ${label} among ${items.map(el => el.textContent).join(' | ')}`);
      return view.click(item);
    },
    closeMenu: () => view.run(win => (win.closeContextMenu as Fn)()),
    scrollToEnd: () => view.run((win) => {
      const wrap = nodeOf(win)?.querySelector<HTMLElement>('.gg-table-wrap');
      if (!wrap) throw new Error('no table to scroll');
      const stand = { scrollTop: 400, scrollHeight: 500, clientHeight: 100 };
      for (const [name, value] of Object.entries(stand)) {
        Object.defineProperty(wrap, name, { configurable: true, writable: true, value });
      }
      wrap.dispatchEvent(new (win.Event as typeof Event)('scroll'));
      // The measures stand for this scroll only: the table keeps its element across draws (D2b-2).
      for (const name of Object.keys(stand)) delete (wrap as unknown as Record<string, unknown>)[name];
    }),
    row: (id, tag) => commitRow(id, tag),
  };
  await script(driver);
  return out;
}
