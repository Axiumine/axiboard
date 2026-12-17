// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page both sides of the Node Knowledge golden run on (knowledge.fixtures.ts):
// index.html's supporting scripts (the shared knowledge-model.js included), the
// page globals the tab reads and calls (which project and tab are on screen, the
// Files tab, the dialogs, the session launcher: stand-ins recorded by name), the
// fake window.api answers and the driver over a golden env (loadLegacy's, or
// renderReact's on top of it).
//
// The driver reaches the tab only through the globals the rest of the page calls
// (renderKnowledgeTab, knRenderSideCard, knOpenImpact, knOpenFileSymbols,
// knOpenSearch, knGitMenuItems, knImpactButtonHtml, knIsAttached, knInstallAgents)
// and through the DOM, never through the lexical state of the legacy files, so the
// React side, which installs facades of the same names, can be driven the same way.
/// <reference types="node" />
/// <reference lib="dom" />
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as F from './knowledge.fixtures';
import type { Driver, ProjectVariant, Rect } from './knowledge.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js') as { normalizeHtml(node: unknown, opts?: object): string };
/**
 * The supporting scripts, in index.html's order. islands-index.js is not built here: loadLegacy
 * runs the UI primitives (bindScrollingTabs, showContextMenu...) in its place. knowledge-model.js
 * is the shared copy: it stays loaded on the React side, which reads it too.
 */
const SUPPORT = ['islands-index.js', 'session-config.js', 'utils.js', 'action-icons.js', 'icons.js', 'knowledge-model.js'];

/** The page: the supporting scripts, then `own` (the legacy tab's files, or none for the React side). */
export function pageHtml(own: string[]): string {
  const scripts = [...SUPPORT, ...own].map(src => `<script src="${src}"></script>`).join('');
  return `<!doctype html><html><body><div id="project-viewer"></div><div id="ws-kn-card-holder"></div>${scripts}</body></html>`;
}

/** The six files of the legacy tab. */
export const LEGACY_SCRIPTS = [
  'project-knowledge-view.js', 'project-knowledge-explore.js', 'project-knowledge-analysis.js',
  'project-knowledge-lens.js', 'project-knowledge-agents.js', 'project-knowledge-links.js',
];

/** What projects-view.js gives the tab (PICONS, pathBasename), run before the scripts. */
export function beforeScripts(env: { dom: { getInternalVMContext(): vm.Context } }): void {
  const context = env.dom.getInternalVMContext();
  // PICONS and pathBasename left projects-view.js with R20a (views/projects, ui/icons.ts): the same globals, from the islands' code.
  new vm.Script(require('../../r20a-islands-classic.js').r20aGlobalsScript(['PICONS', 'pathBasename']) as string).runInContext(context);
}

export const TIME = F.NOW;

// --- The answers of window.api ---

type Json = Record<string, unknown>;
const clone = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

const DEFAULT_TOOLS: Record<string, unknown> = {
  get_architecture: (args: Json) => ((args.aspects as string[] | undefined)?.[0] === 'cycles' ? F.CYCLES : F.ARCHITECTURE),
  get_graph_schema: F.SCHEMA,
  search_graph: (args: Json) => (args.offset ? F.SEARCH_PAGE_2 : F.SEARCH_PAGE_1),
  search_code: (args: Json) => (args.result_offset ? F.CODE_PAGE_2 : F.CODE_PAGE_1),
  get_code_snippet: F.SNIPPET,
  get_file_outline: F.OUTLINE,
  trace_path: (args: Json) => (args.function_name === 'work-demo-app.src.main.run' ? F.TRACE_RUN
    : args.function_name === 'work-demo-app.src.io.readFile' ? { function: args.function_name, callers: { cols: [], rows: [] }, callees: { cols: [], rows: [] } }
      : F.TRACE),
  detect_changes: (args: Json) => (args.scope === 'tests' ? F.IMPACT_TESTS : args.impact_cursor ? F.IMPACT_PAGE_2 : F.IMPACT_PAGE_1),
  query_graph: (args: Json) => (args.offset ? F.QUERY_PAGE_2 : F.QUERY_PAGE_1),
  index_status: F.GAPS,
  check_index_coverage: F.COVERAGE_CHECK,
};

/** The IPC methods the Node Knowledge files call. */
const METHODS = [
  'getKnowledgeStatus', 'getKnowledgeSettings', 'knowledgeQuery', 'knowledgeIndex', 'knowledgeIndexAll', 'knowledgeDownloadBinary',
  'knowledgePickBinary', 'knowledgeRestart', 'knowledgeImportTracesFile', 'knowledgeLens', 'knowledgeLinkCrossRepo', 'knowledgeModules',
  'knowledgeCompare', 'knowledgeAdr', 'knowledgeDeleteIndex', 'knowledgeDeleteInnerGraph', 'knowledgePrompt', 'knowledgeInstallAgents',
  'setKnowledgeSettings', 'setKnowledgeConfig', 'setKnowledgeGlobal', 'openExternal', 'readProjectFile', 'createProjectEntry', 'attachProjectFolder',
];

export class Answers {
  status: unknown = F.fullStatus();
  private methods = new Map<string, unknown>();
  private tools = new Map<string, unknown>();
  private holds = new Map<string, { promise: Promise<unknown>; resolve(value: unknown): void }>();
  private taken = new Map<string, { resolve(value: unknown): void }>();

  setMethod(method: string, value: unknown): void { this.methods.set(method, value); }
  setTool(tool: string, value: unknown): void { this.tools.set(tool, value); }
  hold(method: string): void {
    let resolve!: (value: unknown) => void;
    const promise = new Promise<unknown>(r => { resolve = r; });
    this.holds.set(method, { promise, resolve });
  }
  release(method: string, value?: unknown): void {
    const held = this.holds.get(method) ?? this.taken.get(method);
    if (!held) throw new Error(`nothing held for ${method}`);
    held.resolve(clone(value ?? { ok: true }));
  }

  call(method: string, args: unknown[]): Promise<unknown> {
    const held = this.holds.get(method);
    if (held) {
      this.holds.delete(method);
      this.taken.set(method, held);
      return held.promise;
    }
    return Promise.resolve(clone(this.value(method, args)));
  }

  private value(method: string, args: unknown[]): unknown {
    const custom = this.methods.get(method);
    if (custom !== undefined) return typeof custom === 'function' ? (custom as (...a: unknown[]) => unknown)(...args) : custom;
    switch (method) {
      case 'getKnowledgeStatus': return this.status ?? null;
      case 'getKnowledgeSettings': return { settings: (this.status as Json | null)?.settings ?? {} };
      case 'knowledgeQuery': {
        const [, folder, tool, toolArgs] = args as [string, string, string, Json];
        const answer = this.tools.has(tool) ? this.tools.get(tool) : DEFAULT_TOOLS[tool];
        if (answer === undefined) return { error: `No fixture answers ${tool}` };
        return typeof answer === 'function' ? (answer as (a: Json, f: string) => unknown)(toolArgs ?? {}, folder) : answer;
      }
      case 'setKnowledgeSettings': {
        const [, patch] = args as [string, Json];
        const status = this.status as Json | null;
        const settings = { ...((status?.settings as Json) ?? {}) };
        for (const [key, value] of Object.entries(patch)) if (key !== 'share') settings[key] = value;
        if (status) {
          status.settings = settings;
          for (const [folder, shared] of Object.entries((patch.share as Json) ?? {})) {
            for (const f of (status.folders as Json[]) ?? []) if (f.path === folder) f.shared = shared;
          }
        }
        return { settings };
      }
      case 'knowledgeAdr': {
        const opts = (args[2] ?? {}) as Json;
        return opts.mode === 'outline' ? F.ADR_OUTLINE : opts.mode === 'update' ? { ok: true } : { content: F.ADR_TEXT };
      }
      case 'knowledgeInstallAgents': return (args[0] as Json | undefined)?.dryRun ? { output: 'Would add the server to Claude Code\nWould add its skill' } : { ok: true, output: 'Installed' };
      case 'knowledgePickBinary': return { canceled: true };
      case 'knowledgeImportTracesFile': return { sent: 3, skipped: 1, label: 'run-1' };
      case 'knowledgeLens': return F.LENS;
      case 'knowledgeModules': return F.MODULES;
      case 'knowledgeCompare': return F.COMPARE;
      case 'knowledgePrompt': return { text: 'Explore the demo app, graph first.' };
      case 'readProjectFile': return { content: '' };
      default: return { ok: true };
    }
  }
}

export function createAnswers(): Answers { return new Answers(); }

export function results(answers: Answers): Record<string, unknown> {
  return Object.fromEntries(METHODS.map(method => [method, (...args: unknown[]) => answers.call(method, args)]));
}

// --- The driver ---

// The window's own globals, set by name.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Win = Window & typeof globalThis & Record<string, any>;

export interface GoldenEnv {
  window: Win;
  document: Document;
  dialogs: { type: string; message: string }[];
  fake: { take(): unknown[] };
  html(selector: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: object): Promise<unknown>;
  dispatch(selector: string, type: string, init?: object, ctor?: string): Promise<unknown>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  run<T>(fn: (win: Win) => T): Promise<T>;
  settle(): Promise<void>;
}

interface MenuItem { id?: string; label?: string; onClick?: () => unknown }

const plain = (value: unknown): unknown => (value === undefined ? '(undefined)' : JSON.parse(JSON.stringify(value)));
const normalize = (node: Node | null | undefined, opts: object = {}): string => (node ? golden.normalizeHtml(node, opts) : '');

/** An element as a short name for the snapshot's focus: its tag, id and the data attribute that names it. */
function nameOf(el: Element | null | undefined): string | null {
  if (!el || el === el.ownerDocument.body) return null;
  const mark = ['data-kn-field', 'data-kn-act', 'data-kn-view', 'data-kn-kind', 'data-kn-node'].map(n => (el.hasAttribute(n) ? `[${n}=${el.getAttribute(n)}]` : '')).join('');
  return `${el.localName}${el.id ? `#${el.id}` : ''}${mark}`;
}

/**
 * The driver for one scenario on `env`. The steps recorded by snap() are in `steps`.
 * `variant` is the project the tab shows.
 */
export function createDriver(env: GoldenEnv, variant: ProjectVariant, answers: Answers): { driver: Driver; steps: unknown[] } {
  const win = env.window;
  const doc = env.document;
  // The legacy files subscribe to onKnowledgeChanged when they load, before any scenario: not a call of the scenario.
  env.fake.take();
  const project = F.projectOf(variant);
  const screen = { tab: 'overview' };
  const effects: unknown[] = [];
  const steps: unknown[] = [];
  const menus = new Map<string, MenuItem>();
  const dialogs: { opts: Json; overlay: HTMLElement; closed: boolean }[] = [];
  const theme = { accent: '#8088ff', name: null as string | null };
  let editorMode: 'now' | 'late' | 'never' = 'now';
  let slotRect: Rect | null = { left: 40, top: 96, width: 900, height: 560 };

  const viewer = doc.getElementById('project-viewer') as HTMLElement;
  const rebuild = (): HTMLElement => {
    viewer.innerHTML = '<div class="ws-header"></div><div class="ws-body" id="ws-body"></div>';
    return viewer.querySelector('#ws-body') as HTMLElement;
  };

  // What the project page gives the tab.
  win.selectedProject = () => project;
  win.projectTab = () => screen.tab;
  win.projectViewer = viewer;
  win.findTreeProject = (id: string) => (id === project.id ? project : null);
  win.launchTargetFor = (p: { id: string }) => ({ projectId: p.id, projectPath: F.ROOT, trackId: null });
  win.resolveDefaultSessionOptions = (target: unknown) => Promise.resolve({ target: plain(target), permissionMode: 'default' });
  win.launchNewSession = (target: unknown, options: unknown) => { effects.push({ launchNewSession: { target: plain(target), options: plain(options) } }); };
  win.attachFolderAsk = (p: { id: string }) => { effects.push({ attachFolderAsk: p.id }); return Promise.resolve(null); };
  win.flashSaved = (el: HTMLElement | null) => {
    if (!el) return;
    effects.push({ flashSaved: el.id });
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 1600);
  };

  // The Files tab.
  const filesUiState = { root: project.root as string | undefined, roots: new Map<string | undefined, { root?: string; selected: string | null }>() };
  const filesState = (_p: unknown, root: string | undefined = filesUiState.root) => {
    let s = filesUiState.roots.get(root);
    if (!s) { s = { root, selected: null }; filesUiState.roots.set(root, s); }
    return s;
  };
  const editors = new Map<string, unknown>();
  win.projectEditors = editors;
  const registerEditor = (root: string | undefined, rel: string) => {
    editors.set(String(project.id), { root, rel, panel: { editorView: {}, selectRange: (...range: number[]) => effects.push({ selectRange: range }) } });
  };
  win.filesUi = () => filesUiState;
  win.filesState = filesState;
  win.openFileInProjectEditor = (_p: unknown, rel: string, opts: { root?: string }) => {
    effects.push({ openFileInProjectEditor: [rel, opts] });
    if (editorMode === 'late') registerEditor(opts?.root, rel);
  };
  win.showProjectTab = (p: unknown, tab: string) => {
    const state = tab === 'files' ? filesState(p) : null;
    effects.push({ showProjectTab: tab, ...(state ? { filesRoot: filesUiState.root, selected: state.selected } : {}) });
    screen.tab = tab;
    const body = rebuild();
    if (tab === 'knowledge') win.renderKnowledgeTab(p, body);
    else if (tab === 'files' && editorMode === 'now' && state?.selected) registerEditor(filesUiState.root, state.selected);
  };

  // The dialog scaffold (git-graph-dialogs.js): recorded, its handle gives the tab the dialog's element.
  win.gitGraphOpenDialog = (opts: Json) => {
    const overlay = doc.createElement('div');
    overlay.className = 'gg-dialog-overlay';
    const dialog = doc.createElement('div');
    dialog.className = 'gg-dialog';
    dialog.innerHTML = String(opts.bodyHtml ?? '');
    overlay.appendChild(dialog);
    doc.body.appendChild(overlay);
    const entry = { opts, overlay, closed: false };
    dialogs.push(entry);
    effects.push({
      dialog: {
        title: opts.title, primaryLabel: opts.primaryLabel, primaryDanger: !!opts.primaryDanger, focusSelector: opts.focusSelector ?? null,
        bodyHtml: normalize(dialog, { inner: true }),
      },
    });
    return { dialog, close() { entry.closed = true; overlay.remove(); } };
  };

  // CodeMirror stand-ins: a host with a plain element, an editor with the few members the tab uses.
  type FakeEditor = { text: string; onChange?: () => void; el: HTMLElement; [key: string]: unknown };
  const makeEditor = (host: HTMLElement, text: string, onChange?: () => void): FakeEditor => {
    host.innerHTML = '<div class="fake-editor"></div>';
    const el = host.querySelector('.fake-editor') as HTMLElement;
    el.textContent = text;
    const editor: FakeEditor = {
      text, onChange, el,
      state: { doc: { toString: () => editor.text, get length() { return editor.text.length; } }, replaceSelection: (insert: string) => ({ insert }) },
      dispatch(change: { changes?: { insert: string }; insert?: string }) {
        if (change.changes) editor.text = change.changes.insert;
        else if (change.insert !== undefined) editor.text += change.insert;
        el.textContent = editor.text;
        editor.onChange?.();
      },
      focus() { effects.push('editor.focus'); },
      // The page destroys the editor with the view; the stand-in's element goes with the view's own markup.
      destroy() { delete (host as unknown as { fakeEditor?: FakeEditor }).fakeEditor; },
    };
    (host as unknown as { fakeEditor: FakeEditor }).fakeEditor = editor;
    return editor;
  };
  // The page's globals the app's own types describe more closely than these stand-ins do.
  const loose = win as unknown as Record<string, unknown>;
  const installEditors = (on: boolean): void => {
    if (!on) { delete win.createEditableViewer; delete win.createCodeEditor; delete win.cmGetText; return; }
    loose.createEditableViewer = (host: HTMLElement, text: string, name: string, opts: { wrap?: boolean; statusBar?: boolean; onChange?: () => void } = {}) => {
      effects.push({ createEditableViewer: { text, name, wrap: opts.wrap, statusBar: opts.statusBar } });
      return makeEditor(host, text, opts.onChange);
    };
    loose.createCodeEditor = (host: HTMLElement, opts: { doc: string; language: string; wrap: boolean; onChange?: () => void }) => {
      effects.push({ createCodeEditor: { doc: opts.doc, language: opts.language, wrap: opts.wrap } });
      return makeEditor(host, opts.doc, opts.onChange);
    };
    loose.cmGetText = (editor: FakeEditor) => editor.text;
  };

  // The app's colours, as the Lens takes them.
  loose.AccentColor = { current: () => theme.accent };
  loose.AppTheme = { current: () => theme.name };
  loose.AppThemes = { isLight: (t: string) => t === 'light', regionColors: () => ({ background: '#101820', foreground: '#d0d8e0' }) };

  // The Lens webview: Electron's element is an unknown element here; what the tab calls on it is recorded.
  const unknownProto = (win as unknown as { HTMLUnknownElement: { prototype: Record<string, unknown> } }).HTMLUnknownElement.prototype;
  unknownProto.insertCSS = function insertCSS(css: string) { effects.push({ webview: { insertCSS: String(css).trim() } }); return Promise.resolve('key'); };
  unknownProto.executeJavaScript = function executeJavaScript(code: string) {
    const call = /window\.__axLensRecolor\(([^;]*)\);\s*$/.exec(code);
    effects.push({ webview: { executeJavaScript: call ? call[1] : String(code).slice(0, 80), installsRecolor: /window\.__axLensRecolor = /.test(code) } });
    return Promise.resolve(0);
  };
  unknownProto.reload = function reload() { effects.push({ webview: { reload: true } }); };
  // The Lens slot has a size (jsdom lays nothing out) unless the scenario takes it away.
  const elementProto = win.Element.prototype as unknown as { getBoundingClientRect(this: Element): DOMRect };
  const realRect = elementProto.getBoundingClientRect;
  elementProto.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
    if (this.hasAttribute('data-kn-lens-slot')) {
      const r = slotRect ?? { left: 0, top: 0, width: 0, height: 0 };
      return { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON() { return r; } } as DOMRect;
    }
    return realRect.call(this);
  };

  const describe = (items: MenuItem[]): unknown[] => items.map(item => ({ id: item.id, label: item.label }));
  const clickOn = (label: string) => async () => { const item = menus.get(label); if (!item?.onClick) throw new Error(`no menu item ${label}`); await env.run(() => { item.onClick!(); }); };
  const lastDialog = () => {
    const open = dialogs.filter(d => !d.closed);
    const dialog = open[open.length - 1];
    if (!dialog) throw new Error('no dialog is open');
    return dialog;
  };

  const driver: Driver = {
    status(status) { answers.status = status; },
    answer(method, value) { answers.setMethod(method, value); },
    tool(name, value) { answers.setTool(name, value); },
    hold(method) { answers.hold(method); },
    release(method, value) { answers.release(method, value); },
    editors(on) { installEditors(on); },
    editorAppears(mode) { editorMode = mode; },
    slot(rect) { slotRect = rect; },
    async theme(change) {
      if (change.accent !== undefined) theme.accent = change.accent;
      if (change.name !== undefined) theme.name = change.name;
      await env.run(w => {
        if (change.accent !== undefined) w.dispatchEvent(new w.Event('accent-color-changed'));
        if (change.name !== undefined) w.dispatchEvent(new w.Event('app-theme-changed'));
      });
    },
    async open(view) {
      screen.tab = 'knowledge';
      const body = rebuild();
      await env.run(w => { w.renderKnowledgeTab(project, body); });
      if (view) await env.click(`[data-kn-view="${view}"]`);
    },
    async redraw() {
      const body = rebuild();
      await env.run(w => { w.renderKnowledgeTab(project, body); });
    },
    async showTab(tab) {
      screen.tab = tab;
      rebuild();
      await env.settle();
    },
    async sideCard() {
      const holder = doc.getElementById('ws-kn-card-holder') as HTMLElement;
      let el = doc.getElementById('ws-kn-card');
      if (!el) {
        el = doc.createElement('div');
        el.className = 'ws-card';
        el.id = 'ws-kn-card';
        el.hidden = true;
        holder.appendChild(el);
      }
      const card = el;
      await env.run(w => w.knRenderSideCard(project, card));
    },
    async click(selector) { await env.click(selector); },
    async input(selector, value) { await env.input(selector, value); },
    async change(selector, value) { await env.change(selector, value); },
    async toggle(selector) { await env.click(selector); },
    async submit(selector) { await env.dispatch(selector, 'submit'); },
    async keydown(selector, key, init) { await env.keydown(selector, key, init); },
    async event(selector, type) { await env.dispatch(selector, type); },
    async tolerate(selector) {
      const el = doc.querySelector(selector) as (HTMLElement & { onclick: ((e: Event) => unknown) | null }) | null;
      const handler = el?.onclick;
      if (!el || typeof handler !== 'function') return;
      el.onclick = (e: Event) => {
        const result = handler.call(el, e);
        if (result && typeof (result as Promise<unknown>).catch === 'function') (result as Promise<unknown>).catch(() => undefined);
        return result;
      };
    },
    async editorType(hostSelector, text) {
      const host = doc.querySelector(hostSelector) as (HTMLElement & { fakeEditor?: FakeEditor }) | null;
      if (!host?.fakeEditor) throw new Error(`no fake editor in ${hostSelector}`);
      const editor = host.fakeEditor;
      await env.run(() => { editor.text = text; editor.el.textContent = text; editor.onChange?.(); });
    },
    // In steps of 50 ms, so what waits on a timer (the Files tab's editor, the Lens) lets Promises run between timers.
    async tick(ms) {
      for (let left = ms; left > 0; left -= 50) await env.tick(Math.min(50, left));
    },
    async emit(method, ...args) { await env.emit(method, ...args); },
    async resize() { await env.run(w => { w.dispatchEvent(new w.Event('resize')); }); },
    async webviewEvent(name) {
      const webview = doc.querySelector('webview');
      if (!webview) throw new Error('no webview');
      await env.run(w => { webview.dispatchEvent(new w.Event(name)); });
    },
    async dialogSubmit() {
      const dialog = lastDialog();
      const onSubmit = dialog.opts.onSubmit as (() => Promise<void>) | undefined;
      // The scaffold shows what onSubmit throws in the dialog, which stays open.
      await env.run(() => Promise.resolve(onSubmit?.()).catch((error: Error) => { effects.push({ dialogError: error.message }); }));
    },
    async dialogCancel() {
      const dialog = lastDialog();
      await env.run(() => { (dialog.opts.onCancel as (() => void) | undefined)?.(); dialog.closed = true; dialog.overlay.remove(); });
    },
    async knOpenImpact(folder, against, ref) { await env.run(w => { w.knOpenImpact(project, folder, against, ref); }); },
    async knOpenFileSymbols(folder, rel) { await env.run(w => { w.knOpenFileSymbols(project, folder, rel); }); },
    async knOpenSearch(folder, query) { await env.run(w => { w.knOpenSearch(project, folder, query); }); },
    async knIsAttached(folder) {
      const result = await env.run(w => w.knIsAttached(project, folder));
      effects.push({ knIsAttached: [folder, result] });
    },
    async knImpactButtonHtml() {
      const html = await env.run(w => w.knImpactButtonHtml() as string);
      effects.push({ knImpactButtonHtml: normalize(doc.createRange().createContextualFragment(html)) });
    },
    async knGitMenuItems(kind, commitHash, folder) {
      const items = await env.run(w => w.knGitMenuItems({ projectId: project.id, folderPath: folder ?? F.APP }, kind, commitHash ? { hash: commitHash } : undefined) as MenuItem[]);
      for (const item of items) if (item.label) menus.set(item.label, item);
      effects.push({ knGitMenuItems: { kind, commit: commitHash ?? null, folder: folder ?? F.APP, items: describe(items) } });
    },
    async menuClick(label) { await clickOn(label)(); },
    async knInstallAgents() {
      await env.run(w => w.knInstallAgents((r: unknown) => { effects.push({ installDone: plain(r) }); }));
    },
    async settle() { await env.settle(); },
    snap(label) {
      const body = doc.querySelector('#ws-body');
      const card = doc.getElementById('ws-kn-card');
      steps.push({
        label,
        tab: screen.tab,
        bodyClass: body ? body.className : null,
        html: body ? env.html('#ws-body') : '',
        ...(card ? { cardHtml: normalize(card), cardHidden: card.hidden } : {}),
        lensHtml: [...doc.querySelectorAll('.kn-lens-host')].map(host => normalize(host)).join('\n'),
        dialogsHtml: [...doc.querySelectorAll('.gg-dialog-overlay')].map(o => normalize(o, { inner: true })).join('\n'),
        calls: env.fake.take(),
        effects: effects.splice(0),
        alerts: env.dialogs.splice(0),
        focus: nameOf(doc.activeElement),
      });
    },
  };
  return { driver, steps };
}
