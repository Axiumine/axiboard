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
import { bindPageDeps, functionOf, golden as harness, invoke, pageLacking } from '../../../../testing/git-graph/kit';
import { fieldsIn, isList } from '../../../common/unknown-values';
import { present } from '../../../common/present';
import { NOW, PROJECT, SCENARIOS, getProjectForges } from './golden-scenarios';
import type { GgProject } from './golden-scenarios';
import { ROOT, STEPS, commitRow } from './golden-steps';

export { ROOT, STEPS };

const require = createRequire(import.meta.url);
// What the tab asks of the page goes through page-deps.ts (the seam is bound in openView): the stand-ins and functions of
// the scenario's window are heard.
const installRepoTabs = functionOf(require('../../../../testing/repo-tabs-vm.js'), 'installRepoTabs');
// R20a: projectsUi, PICONS and the project helpers left projects-view.js for the islands bundle.
const r20aIslandsScript = functionOf(require('../../../../testing/r20a-islands-classic.js'), 'r20aIslandsScript');
// R20b: the project page left projects-view.js and project-window.js for the islands bundle: published here once they are gone.
const r20bInstallIslands = functionOf(require('../../../../testing/r20b-islands-classic.js'), 'r20bInstallIslands');
export type ApiResults = Record<string, unknown>;

/** The harness (testing/golden/index.js) as far as this driver uses it. */
export interface Golden {
  loadLegacy(opts: object): Promise<View>;
  renderReact(element: React.ReactElement, opts: object): Promise<View>;
}

/** The page's window: what the driver and its stand-ins use of it, and any global by its name. */
export type PageWindow = Record<string, unknown> & Pick<Window & typeof globalThis, 'document' | 'Event' | 'HTMLElement' | 'MouseEvent'>;

/** The env of loadLegacy / renderReact: the page, its fake api, the interactions. */
export interface View {
  window: PageWindow;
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
  run(fn: (win: PageWindow) => unknown): Promise<unknown>;
  settle(): Promise<void>;
  unmount?: () => Promise<void>;
  close(): void;
}

/** One step of a scenario: the tab and what is on top of it, then and there. */
export interface Snapshot {
  step: string;
  html: string;
  overlayHtml: string;
  calls: { method: string; args: unknown[] }[];
  /** The list of the stand-ins' calls, as JSON keeps it. */
  stubCalls: unknown;
  localStorage: Record<string, unknown>;
}

/** The api calls that are this view's (the page's own background ones are not). */
const OWN = /Git|git|FileExternally|writeClipboard|openExternal|openPath/;
/** What can sit on top of the tab. */
const OVERLAYS = ['.ctx-menu', '.gg-dialog-overlay', '.gg-confirm-overlay', '#gg-cmp-overlay', '#gg-diff-host', '.project-popover'];

/** A marker in `host` for a viewer of CodeMirror: what kind, and of which file. */
function markViewer(host: HTMLElement, kind: 'diff' | 'file', path: string): void {
  const marker = host.ownerDocument.createElement('div');
  marker.className = 'viewer-stub';
  marker.dataset.kind = kind;
  marker.dataset.path = path;
  host.replaceChildren(marker);
}

/** The stand-ins of page functions the tab calls and this golden does not run for real. */
function installStandIns(page: Record<string, unknown>, project: GgProject): void {
  const calls: unknown[] = [];
  page.__ggStubCalls = calls;
  page.selectedProject = () => project;
  page.projectTab = () => 'git';
  // The commit dialog and the terminal, recorded by name.
  page.openCommitDialog = (...args: unknown[]) => {
    calls.push({ openCommitDialog: args });
  };
  page.launchTerminalSession = (...args: unknown[]) => {
    calls.push({ launchTerminalSession: args });
  };
  // CodeMirror's viewers (not loaded in jsdom): a marker with what they were asked to show.
  page.createUnifiedMergeViewer = (host: HTMLElement, before: string, after: string, { filename: path, ...opts }: { filename: string }) => {
    calls.push({ createUnifiedMergeViewer: [path, before, after, opts] });
    markViewer(host, 'diff', path);
    return null;
  };
  page.createReadOnlyViewer = (host: HTMLElement, content: string, path: string) => {
    calls.push({ createReadOnlyViewer: [path, content] });
    markViewer(host, 'file', path);
    return null;
  };
}

/** With the React side, the page's functions are also reachable as bare globals of the test's realm (as in a browser, where window is the global object). */
function exposePageFunctions(view: View): () => void {
  const win = view.window;
  const added: string[] = [];
  for (const name of Object.getOwnPropertyNames(win)) {
    const held = fieldsIn(Object.getOwnPropertyDescriptor(win, name)).value;
    if (name in globalThis || typeof held !== 'function') continue;
    Object.defineProperty(globalThis, name, { configurable: true, enumerable: false, get: () => win[name] });
    added.push(name);
  }
  return () => {
    for (const name of added) Reflect.deleteProperty(globalThis, name);
  };
}

/** A ViewerPanel whose every method does nothing: `new` on it gives the proxy it returns. */
function InertViewerPanel(this: object): object {
  return new Proxy(this, { get: (target, key): unknown => (key in target ? Reflect.get(target, key) : () => undefined) });
}

/** What the page holds before its classic scripts run. */
function classicGlobals(workspace: (env: { window: unknown }) => void, terminals: (env: { window: unknown }) => void): (env: { window: unknown }) => void {
  return (env) => {
    // The terminals' globals (RF5), as islands-index.js installs them before the page's scripts.
    terminals(env);
    // The shell (app/shell/core.ts) makes the plan panel's ViewerPanel at load; the viewer is an island since R4 and
    // the Git Graph never uses it: an inert stand-in lets the shell start as on the page.
    fieldsIn(env.window).ViewerPanel = InertViewerPanel;
    workspace(env);
    installRepoTabs(env.window, repoTabsModule);
    invoke(fieldsIn(env.window), 'eval', r20aIslandsScript());
    r20bInstallIslands(env.window);
    // R13a: FICONS left project-files-view.js; on the page installProjectFilesTab publishes it.
    fieldsIn(env.window).FICONS = FICONS;
  };
}

/**
 * The page of a scenario with the tab drawn: index.html with its classic
 * scripts, the git workspace's and the repository tabs' helpers installed, the
 * page stand-ins, then renderProjectGitWorkspace into a fresh body, with the
 * Git Graph island installed over the legacy tab.
 */
export async function openView(golden: Golden, scenario: string): Promise<View> {
  const spec = SCENARIOS[scenario];
  if (!spec) throw new Error(`no scenario ${scenario}`);
  const project = spec.project ?? PROJECT;
  const results = { getProjectForges, ...(typeof spec.results === 'function' ? spec.results() : spec.results) };
  const view = await golden.loadLegacy({
    page: 'index',
    results,
    localStorage: spec.localStorage ?? {},
    time: NOW,
    onScriptError: 'collect',
    beforeScripts: classicGlobals(await gitWorkspaceBeforeScripts(), terminalBeforeScripts()),
  });
  installStandIns(view.window, project);
  // renderReact installs the page's globals (window, document, the fake clock) for React.
  const drive: View = await golden.renderReact(React.createElement(React.Fragment), { env: view, lexical: ['PICONS', 'FICONS', 'openCtxMenu', 'GG_COMPARE_MAX'] });
  const { installGitGraph } = await import('../../../../testing/page-names/views/git-graph/island');
  installGitGraph();
  // R12b: git-graph-{compare,dialogs,menus,settings}.js are gone from the page too.
  const { installGitGraphParts } = await import('../../../../testing/page-names/views/git-graph/parts-island');
  installGitGraphParts();
  const { pageDeps } = await import('./page-deps');
  // The legacy pages of these goldens have no knowledge links (project-knowledge-links.js): no items of theirs.
  bindPageDeps(
    pageDeps,
    pageLacking(() => drive.window, { knGitMenuItems: () => [] }),
  );
  // On the page globalThis is window: give the test's globalThis the page's
  // functions, the island's included.
  const unexpose = exposePageFunctions(drive);
  // renderReact gives every env its unmount.
  const unmount = present(drive.unmount, 'unmount of renderReact').bind(drive);
  drive.unmount = async () => {
    unexpose();
    await unmount();
  };
  drive.fake.take();
  await drive.run((win) => {
    const doc = win.document;
    const root = doc.createElement('div');
    root.id = ROOT.slice(1);
    doc.body.appendChild(root);
    invoke(win, 'renderProjectGitWorkspace', project, root);
  });
  for (let i = 0; i < 4; i++) await drive.settle();
  return drive;
}

// --- Snapshots ---

function storedPrefs(view: View): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(view.localStorage.dump())) {
    if (!key.startsWith('gitGraph.')) continue;
    try {
      out[key] = JSON.parse(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function overlayMarkup(view: View): string {
  const parts: string[] = [];
  for (const selector of OVERLAYS) {
    view.document.querySelectorAll(selector).forEach((el) => parts.push(harness.normalizeHtml(el)));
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
  run(fn: (win: PageWindow) => unknown): Promise<unknown>;
  setResult(method: string, result: unknown): void;
  /** Click the item of the open context menu with this label. */
  menuItem(label: string): Promise<unknown>;
  closeMenu(): Promise<unknown>;
  /** Make the table scroller report that it is scrolled to its end, and scroll it. */
  scrollToEnd(): Promise<unknown>;
  /** The selector of a row of the table (hash of an id, `tag:` for a repository's tag). */
  row(id: string, tag?: string): string;
}

/** A copy of `calls` with what JSON keeps of them. */
const asJson = (calls: unknown[]): unknown => JSON.parse(JSON.stringify(calls));

/** Takes the scenario's snapshots into `out`: the tab, what is on top of it, and what was asked since the last one. */
function snapshotsInto(view: View, out: Snapshot[]): (step: string) => Promise<void> {
  return async (step) => {
    for (let i = 0; i < 2; i++) await view.settle();
    const stubs = [view.window.__ggStubCalls].filter(isList)[0] ?? [];
    out.push({
      step,
      html: view.html(ROOT),
      overlayHtml: overlayMarkup(view),
      calls: view.fake.take().filter((call) => OWN.test(call.method)),
      stubCalls: asJson(stubs.splice(0)),
      localStorage: storedPrefs(view),
    });
  };
}

/** Makes the table scroller report that it is scrolled to its end, and scrolls it. */
function scrollTableToEnd(win: PageWindow): void {
  const wrap = win.document.querySelector(ROOT)?.querySelector<HTMLElement>('.gg-table-wrap');
  if (!wrap) throw new Error('no table to scroll');
  const stand = { scrollTop: 400, scrollHeight: 500, clientHeight: 100 };
  for (const [name, value] of Object.entries(stand)) {
    Object.defineProperty(wrap, name, { configurable: true, writable: true, value });
  }
  wrap.dispatchEvent(new win.Event('scroll'));
  // The measures stand for this scroll only: the table keeps its element across draws (D2b-2).
  for (const name of Object.keys(stand)) Reflect.deleteProperty(wrap, name);
}

/** Clicks the item of the open context menu with this label. */
async function clickMenuItem(view: View, label: string): Promise<unknown> {
  const items = [...view.document.querySelectorAll<HTMLElement>('.ctx-menu .ctx-item')];
  const item = items.find((el) => el.querySelector('.ctx-label')?.textContent === label);
  if (!item) throw new Error(`no menu item ${label} among ${items.map((el) => el.textContent).join(' | ')}`);
  return view.click(item);
}

/** What a scenario's script is handed, over `view`. */
function driverOf(view: View, project: GgProject, snap: Driver['snap']): Driver {
  const withEl = (selector: string | Element): string | Element => selector;
  return {
    view,
    project,
    snap,
    click: (s) => view.click(withEl(s)),
    input: (s, v) => view.input(withEl(s), v),
    change: (s, v) => view.change(withEl(s), v),
    key: (key, init, selector = 'body') => view.keydown(selector, key, init),
    dispatch: (s, type, init, ctor) => view.dispatch(withEl(s), type, init, ctor),
    rightClick: (s) => view.dispatch(withEl(s), 'contextmenu', { clientX: 40, clientY: 60 }, 'MouseEvent'),
    tick: (ms) => view.tick(ms),
    emit: (method, ...args) => view.emit(method, ...args),
    run: (fn) => view.run(fn),
    setResult: (method, result) => view.fake.setResult(method, result),
    menuItem: (label) => clickMenuItem(view, label),
    closeMenu: () => view.run((win) => invoke(win, 'closeContextMenu')),
    scrollToEnd: () => view.run(scrollTableToEnd),
    row: (id, tag) => commitRow(id, tag),
  };
}

/** Runs a scenario's interactions on `view` and returns the snapshots they took, in order. */
export async function drive(view: View, name: string): Promise<Snapshot[]> {
  const spec = SCENARIOS[name];
  if (!spec) throw new Error(`no scenario ${name}`);
  const project = spec.project ?? PROJECT;
  const script = STEPS[spec.steps];
  if (!script) throw new Error(`no steps ${spec.steps}`);
  const out: Snapshot[] = [];
  await script(driverOf(view, project, snapshotsInto(view, out)));
  return out;
}
