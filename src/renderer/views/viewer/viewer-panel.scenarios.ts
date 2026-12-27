// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the viewer panel's tests share (viewer-panel.*.test.tsx): a stand-in for the editor (CodeMirror's view and the
// editor module's helpers, which the page puts on window), the members of window.api the panel calls, and the
// shims jsdom lacks. Every stub is a member of window, so a test takes one away to try the panel without it.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { marked } from 'marked';
import { ViewerPanel, viewerPanels } from './viewer-panel';
import type { ViewerPanelOptions } from './viewer-panel';
import { unchecked } from '../../../../testing/stand-in';

interface Line {
  number: number;
  from: number;
  to: number;
  length: number;
}

/** CodeMirror's document, over a string. */
class FakeDoc {
  private readonly read: () => string;
  constructor(read: () => string) {
    this.read = read;
  }
  toString(): string {
    return this.read();
  }
  get length(): number {
    return this.read().length;
  }
  get lines(): number {
    return this.read().split('\n').length;
  }
  line(number: number): Line {
    const lines = this.read().split('\n');
    const text = lines.at(number - 1);
    if (number < 1 || text === undefined) throw new RangeError(`Invalid line number ${number}`);
    const from = lines.slice(0, number - 1).reduce((total, line) => total + line.length + 1, 0);
    return { number, from, to: from + text.length, length: text.length };
  }
  lineAt(position: number): Line {
    const before = this.read().slice(0, position);
    return this.line(before.split('\n').length);
  }
}

export interface Spec {
  changes?: { from: number; to: number; insert: string };
  selection?: { anchor: number; head?: number };
  effects?: unknown;
  scrollIntoView?: boolean;
}

/** The editor's view as the panel uses it. */
export class FakeEditorView {
  text: string;
  head = 0;
  anchor = 0;
  dom = document.createElement('div');
  scrollDOM = document.createElement('div');
  destroyed = false;
  measured = 0;
  focused = 0;
  dispatched: Spec[] = [];
  onChange: (() => void) | undefined;
  options: Record<string, unknown>;
  wrapExtensions: unknown[] = [];
  doc = new FakeDoc(() => this.text);
  _wrapCompartment = {
    reconfigure: (extension: unknown): unknown => {
      this.wrapExtensions.push(extension);
      return { wrap: extension };
    },
  };

  constructor(host: HTMLElement, text: string, options: Record<string, unknown> = {}) {
    this.text = text;
    this.options = options;
    this.onChange = unchecked<(() => void) | undefined>(options.onChange);
    host.append(this.dom);
  }

  get state(): { doc: FakeDoc; selection: { main: { head: number } } } {
    return { doc: this.doc, selection: { main: { head: this.head } } };
  }

  dispatch(spec: Spec): void {
    this.dispatched.push(spec);
    if (spec.changes) {
      const { from, to, insert } = spec.changes;
      this.text = this.text.slice(0, from) + insert + this.text.slice(to);
      this.onChange?.();
    }
    if (spec.selection) {
      this.anchor = spec.selection.anchor;
      this.head = spec.selection.head ?? spec.selection.anchor;
    }
  }

  /** What typing does: the text becomes `text`, and the editor says it changed. */
  type(text: string): void {
    this.dispatch({ changes: { from: 0, to: this.text.length, insert: text } });
  }
  destroy(): void {
    this.destroyed = true;
  }
  requestMeasure(): void {
    this.measured++;
  }
  focus(): void {
    this.focused++;
  }
}

/** The find bar of a preview. */
export class FakePreviewFind {
  log: string[] = [];
  host: HTMLElement;
  view: HTMLElement;
  options: { onReplaceInSource: () => void };
  constructor(host: HTMLElement, view: HTMLElement, options: { onReplaceInSource: () => void }) {
    this.host = host;
    this.view = view;
    this.options = options;
  }
  open(): void {
    this.log.push('open');
  }
  findNext(direction: number): void {
    this.log.push(`next:${direction}`);
  }
  close(options: { focus: boolean }): void {
    this.log.push(`close:${options.focus}`);
  }
  refresh(): void {
    this.log.push('refresh');
  }
}

/** The members of window.api the panel calls. */
export interface PanelApi {
  platform: string;
  readFileForPanel: Mock;
  watchFile: Mock;
  unwatchFile: Mock;
  onFileChanged: Mock;
  onDraftChanged: Mock;
  getDraft: Mock;
  setDraft: Mock;
  removeDraft: Mock;
  getFileChangeBase: Mock;
  confirmUnsavedChanges: Mock;
  revealFile: Mock;
  openExternal: Mock;
  openPath: Mock;
  resolveDocumentLink: Mock;
  openFileExternally: Mock;
  shareFile: Mock;
}

export interface PanelWorld {
  api: PanelApi;
  editors: FakeEditorView[];
  finds: FakePreviewFind[];
  merges: { host: HTMLElement; disk: string; text: string; filePath: string; destroyed: boolean }[];
  baseCalls: [FakeEditorView, string | null][];
  fileChanged: ((path: string) => void)[];
  draftChanged: ((change: object) => void)[];
  objectUrls: string[];
  revokedUrls: string[];
  /** Take away a stub (the page without that part of the editor). */
  without(...names: string[]): void;
}

const STUBS = ['createCodeEditor', 'createEditableViewer', 'createPlanEditor', 'cmGetText', 'cmSetText', 'cmSetChangeBase', 'cmSyntaxCheck', 'cmOpenSearch', 'cmOpenGotoLine', 'cmCreatePreviewFind', 'cmRunEditorKeys', 'createUnifiedMergeViewer', 'CMEditorView', 'cmNormalizeEol', 'marked'];

interface Handlers {
  fileChanged: ((path: string) => void)[];
  draftChanged: ((change: object) => void)[];
}

type Parts = Pick<PanelWorld, 'editors' | 'finds' | 'merges' | 'baseCalls'>;

/** The editor factories and helpers, as the page's editor module gives them. */
function editorStubs({ editors, baseCalls }: Parts): Record<string, unknown> {
  const make = (host: HTMLElement, text: string, options: Record<string, unknown> = {}): FakeEditorView => {
    const view = new FakeEditorView(host, text, options);
    editors.push(view);
    return view;
  };
  return {
    createCodeEditor: (host: HTMLElement, options: { doc: string }) => make(host, options.doc, { ...options }),
    createEditableViewer: (host: HTMLElement, text: string, name: string, options: object) => make(host, text, { name, ...options }),
    createPlanEditor: (host: HTMLElement, options: object) => make(host, '', { ...options }),
    cmGetText: (view: FakeEditorView) => view.text,
    cmSetText: (view: FakeEditorView, text: string) => {
      if (view.text !== text) view.dispatch({ changes: { from: 0, to: view.text.length, insert: text } });
    },
    cmSetChangeBase: (view: FakeEditorView, base: string | null) => {
      baseCalls.push([view, base]);
    },
    cmSyntaxCheck: () => null,
    cmOpenSearch: () => true,
    cmOpenGotoLine: () => {},
    cmRunEditorKeys: () => true,
    CMEditorView: { lineWrapping: 'LINE_WRAPPING', scrollIntoView: (position: number, options: object) => ({ scrollTo: position, options }) },
    cmNormalizeEol: (text: string | null | undefined) => (text ?? '').replace(/\r\n/g, '\n'),
    marked: { parse: (text: string, options?: object) => unchecked<string>(marked.parse(text, { gfm: true, breaks: true, ...options })) },
  };
}

/** The preview find bar and the compare viewer, with a log of what was made. */
function widgetStubs({ finds, merges }: Parts): Record<string, unknown> {
  return {
    cmCreatePreviewFind: (host: HTMLElement, view: HTMLElement, options: { onReplaceInSource: () => void }) => {
      const find = new FakePreviewFind(host, view, options);
      finds.push(find);
      return find;
    },
    createUnifiedMergeViewer: (host: HTMLElement, disk: string, text: string, { filename: filePath }: { filename: string }) => {
      const merge = {
        host,
        disk,
        text,
        filePath,
        destroyed: false,
        destroy() {
          merge.destroyed = true;
        },
      };
      merges.push(merge);
      return merge;
    },
  };
}

/** window.api, whose event subscriptions (main's events) land in `handlers`. */
function makeApi(handlers: Handlers): PanelApi {
  return {
    platform: 'linux',
    readFileForPanel: vi.fn(),
    watchFile: vi.fn(),
    unwatchFile: vi.fn(),
    onFileChanged: vi.fn((callback: (path: string) => void) => {
      handlers.fileChanged.push(callback);
    }),
    onDraftChanged: vi.fn((callback: (change: object) => void) => {
      handlers.draftChanged.push(callback);
    }),
    getDraft: vi.fn().mockReturnValue(null),
    setDraft: vi.fn().mockReturnValue({ ok: true }),
    removeDraft: vi.fn(),
    getFileChangeBase: vi.fn().mockResolvedValue({ base: null }),
    confirmUnsavedChanges: vi.fn().mockResolvedValue('save'),
    revealFile: vi.fn(),
    openExternal: vi.fn().mockResolvedValue(undefined),
    openPath: vi.fn().mockResolvedValue(undefined),
    resolveDocumentLink: vi.fn(),
    openFileExternally: vi.fn().mockResolvedValue({ ok: true }),
    shareFile: vi.fn().mockResolvedValue({ ok: true }),
  };
}

/** Put the editor stubs and window.api in the window, and the shims the panel's browser has. */
export function installPanelWorld(): PanelWorld {
  const parts: Parts = { editors: [], finds: [], merges: [], baseCalls: [] };
  Object.assign(window, editorStubs(parts), widgetStubs(parts));
  const handlers: Handlers = { fileChanged: [], draftChanged: [] };
  const api = makeApi(handlers);
  Object.defineProperty(window, 'api', { configurable: true, value: api });

  // jsdom has no object URLs and no clipboard.
  const objectUrls: string[] = [];
  const revokedUrls: string[] = [];
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => {
      const url = `blob:${objectUrls.length + 1}`;
      objectUrls.push(url);
      return url;
    },
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: (url: string) => {
      revokedUrls.push(url);
    },
  });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });

  return {
    api,
    ...parts,
    objectUrls,
    revokedUrls,
    ...handlers,
    without(...names) {
      for (const name of names) Reflect.deleteProperty(window, name);
    },
  };
}

/** Let every panel of the test go (its timers and its place in the window's list), then take the world's stubs out of the window. */
export function removePanelWorld(): void {
  for (const panel of [...viewerPanels]) panel.dispose({ discard: true });
  for (const name of STUBS) Reflect.deleteProperty(window, name);
}

/** A panel in a container of the page; `shown` gives the container a box, as a layout would. */
/** The options of a panel, `noSave` for a panel that has no way to save (a read-only host). */
export type PanelOptions = ViewerPanelOptions & { noSave?: boolean };

export function makePanel({ noSave = false, ...options }: PanelOptions = {}, shown = true, PanelClass: typeof ViewerPanel = ViewerPanel): ViewerPanel {
  const container = document.createElement('div');
  document.body.append(container);
  if (shown) container.getClientRects = () => unchecked<DOMRectList>([{}] as unknown);
  const save = noSave ? {} : { onSave: () => ({ ok: true }) };
  return new PanelClass(container, { language: 'auto', copyPath: true, copyContent: true, ...save, ...options });
}

/** The editor of a panel, which the test knows is there. */
export function editorOf(panel: ViewerPanel): FakeEditorView {
  const view = unchecked<FakeEditorView | null>(panel.editorView);
  if (!view) throw new Error('the panel has no editor');
  return view;
}

/** A media answer of readFileForPanel (an image of three bytes). */
export const IMAGE = { ok: true, previewType: 'image', mimeType: 'image/png', base64: 'AAEC', content: '' };
