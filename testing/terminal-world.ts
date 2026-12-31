// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A world for the tests of src/renderer/terminal/terminal-manager.ts under vitest: xterm and its add-ons as fakes that
// record what is done to them (the vitest config aliases each package to a stand-in that makes the page's global of its
// name: testing/xterm/*), the page's elements the terminals live in, and window.api as a recorder.
import type { IModes, Terminal } from '@xterm/xterm';
import { vi } from 'vitest';
import { unchecked } from './stand-in';
import { callable } from './must';

/** What the fakes were asked, in order: [what, ...arguments]. */
export const log: unknown[][] = [];

/** The first entry of the log named `what`, with its arguments. */
export const calls = (what: string): unknown[][] => log.filter((entry) => entry[0] === what).map((entry) => entry.slice(1));

type Handler = (...args: never[]) => unknown;

/** The fields of a keydown the manager's key handler reads. */
export interface KeyEventLike {
  key: string;
  type: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  keyCode: number;
  isComposing: boolean;
  preventDefault(): void;
  _handled?: boolean;
}

export interface FakeLinkHandler {
  /** Takes nothing back, as xterm's: what it starts goes on by itself. */
  activate(event: unknown, uri: string): void;
  hover(event: unknown, uri: string): void;
  leave(): void;
}
export interface FakeLink {
  text: string;
  activate(event: unknown, text?: string): unknown;
}
export interface FakeLinkProvider {
  provideLinks(y: number, callback: (links: FakeLink[] | undefined) => void): unknown;
}
export interface FakeBuffer {
  viewportY: number;
  baseY: number;
  length: number;
  getLine(y: number): unknown;
  getNullCell?(): unknown;
}
/** What the manager makes a terminal with, as far as a test reads it. */
export type FakeOptions = Record<string, unknown> & { linkHandler?: FakeLinkHandler };

export class FakeAddon {
  readonly name: string;
  readonly args: unknown[];
  disposed = 0;
  constructor(name = 'addon', ...args: unknown[]) {
    this.name = name;
    this.args = args;
  }
  activatedWith: unknown;
  activate(terminal?: unknown): void {
    this.activatedWith = terminal;
    log.push([`${this.name}.activate`]);
  }
  dispose(): void {
    this.disposed += 1;
    log.push([`${this.name}.dispose`]);
  }
}

export class FakeFitAddon extends FakeAddon {
  dims: { cols: number; rows: number } | undefined = { cols: 100, rows: 30 };
  constructor() {
    super('FitAddon');
  }
  proposeDimensions() {
    return this.dims;
  }
  fit() {
    log.push(['fit']);
  }
}

/** Three matches for any query but 'none'; with decorations on, each search says which one is current. */
export class FakeSearchAddon extends FakeAddon {
  listeners: ((results: { resultIndex: number; resultCount: number }) => void)[] = [];
  constructor() {
    super('SearchAddon');
  }
  get onDidChangeResults() {
    return (listener: (results: { resultIndex: number; resultCount: number }) => void) => {
      this.listeners.push(listener);
      return {
        dispose: () => {
          this.listeners = this.listeners.filter((l) => l !== listener);
        },
      };
    };
  }
  findNext(query: string, options?: unknown) {
    log.push(['findNext', query, options]);
    return query !== 'none';
  }
  findPrevious(query: string, options?: unknown) {
    log.push(['findPrevious', query, options]);
    return query !== 'none';
  }
  clearDecorations() {
    log.push(['clearDecorations']);
  }
}

export class FakeTerminal {
  static readonly all: FakeTerminal[] = [];
  readonly options: FakeOptions;
  addons: FakeAddon[] = [];
  osc = new Map<number, (payload: string) => boolean>();
  handlers: Record<'data' | 'resize' | 'title' | 'scroll', Handler[]> = { data: [], resize: [], title: [], scroll: [] };
  linkProviders: FakeLinkProvider[] = [];
  keyHandler: ((event: KeyEventLike) => boolean) | null = null;
  selection = '';
  written: string[] = [];
  element: HTMLElement | undefined;
  buffer: { active: FakeBuffer } = { active: { viewportY: 0, baseY: 0, length: 0, getLine: (): unknown => undefined } };
  unicode = { activeVersion: '6' };
  modes: { mouseTrackingMode: IModes['mouseTrackingMode'] } = { mouseTrackingMode: 'none' };
  pasted: string[] = [];
  cols = 80;
  rows: number;
  disposed = 0;
  readonly parser = {
    registerOscHandler: (code: number, handler: (payload: string) => boolean) => {
      this.osc.set(code, handler);
      return {
        dispose: () => {
          log.push(['osc.dispose', code]);
        },
      };
    },
  };
  constructor(options: FakeOptions = {}) {
    this.options = { ...options };
    this.rows = Number(options.rows ?? 24);
    FakeTerminal.all.push(this);
  }
  loadAddon(addon: FakeAddon) {
    this.addons.push(addon);
    addon.activate(this);
  }
  open(container: HTMLElement) {
    const element = document.createElement('div');
    element.className = 'xterm';
    element.innerHTML = '<div class="xterm-screen"></div><textarea class="xterm-helper-textarea"></textarea>';
    container.appendChild(element);
    this.element = element;
  }
  attachCustomKeyEventHandler(handler: (event: KeyEventLike) => boolean) {
    this.keyHandler = handler;
  }
  on(kind: 'data' | 'resize' | 'title' | 'scroll', handler: Handler) {
    this.handlers[kind].push(handler);
    return {
      dispose: () => {
        this.handlers[kind] = this.handlers[kind].filter((h) => h !== handler);
      },
    };
  }
  onData(handler: (data: string) => void) {
    return this.on('data', handler);
  }
  onResize(handler: (size: { cols: number; rows: number }) => void) {
    return this.on('resize', handler);
  }
  onTitleChange(handler: (title: string) => void) {
    return this.on('title', handler);
  }
  onScroll(handler: () => void) {
    return this.on('scroll', handler);
  }
  registerLinkProvider(provider: FakeLinkProvider) {
    this.linkProviders.push(provider);
    return {
      dispose: () => {
        log.push(['linkProvider.dispose']);
      },
    };
  }
  write(data: string, callback?: () => void) {
    this.written.push(data);
    callback?.();
  }
  resize(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    for (const handler of this.handlers.resize) callable(handler)({ cols, rows });
  }
  focus() {
    log.push(['focus']);
  }
  selectAll() {
    log.push(['selectAll']);
  }
  paste(text: string) {
    this.pasted.push(text);
  }
  scrollToBottom() {
    log.push(['scrollToBottom']);
  }
  scrollLines(lines: number) {
    log.push(['scrollLines', lines]);
  }
  hasSelection() {
    return !!this.selection;
  }
  getSelection() {
    return this.selection;
  }
  dispose() {
    this.disposed += 1;
    for (const addon of [...this.addons].reverse()) addon.dispose();
  }
  // Test drivers, not xterm's.
  type(data: string) {
    for (const handler of this.handlers.data) callable(handler)(data);
  }
  title(text: string) {
    for (const handler of this.handlers.title) callable(handler)(text);
  }
  /** A key through the custom handler: what it answered, whether it prevented the default, and whether the page's listeners are told. */
  key(init: Partial<KeyEventLike> & { key: string }) {
    let prevented = false;
    const event: KeyEventLike = {
      type: 'keydown',
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      shiftKey: false,
      keyCode: 0,
      isComposing: false,
      ...init,
      preventDefault: () => {
        prevented = true;
      },
    };
    const result = this.keyHandler?.(event);
    return { result, prevented, handled: !!event._handled };
  }
}

type WorldWindow = Window & {
  Terminal?: unknown;
  FitAddon?: unknown;
  WebLinksAddon?: unknown;
  SearchAddon?: unknown;
  UnicodeGraphemesAddon?: unknown;
  WebglAddon?: unknown;
  AppTheme?: unknown;
  api?: unknown;
};

/** The calls window.api records, by name: [name, ...arguments]. */
export const apiCalls = (name: string): unknown[][] => log.filter((entry) => entry[0] === `api.${name}`).map((entry) => entry.slice(1));

/** Puts the fakes on window (xterm's stand-ins read them), the page's elements in the document, and a recording window.api. */
export function installTerminalWorld({ platform = 'linux', results = {} }: { platform?: string; results?: Record<string, unknown> } = {}): void {
  const win = window as WorldWindow;
  FakeTerminal.all.length = 0;
  log.length = 0;
  win.Terminal = FakeTerminal;
  win.FitAddon = { FitAddon: FakeFitAddon };
  win.SearchAddon = { SearchAddon: FakeSearchAddon };
  win.WebLinksAddon = {
    WebLinksAddon: class extends FakeAddon {
      constructor(handler?: unknown, options?: unknown) {
        super('WebLinksAddon', handler, options);
      }
    },
  };
  win.UnicodeGraphemesAddon = {
    UnicodeGraphemesAddon: class extends FakeAddon {
      constructor() {
        super('UnicodeGraphemesAddon');
      }
    },
  };
  document.body.innerHTML = '<div id="placeholder"></div><span id="grid-viewer-count"></span><div id="terminals"></div>' + '<div class="session-item" data-session-id="s1"></div><div class="session-item active" data-session-id="s2"></div>';
  const own: Record<string, unknown> = { platform };
  /** What a call of window.api's method `key` answers (every one is recorded). */
  const call = (key: string, args: unknown[]): unknown => {
    log.push([`api.${key}`, ...args]);
    if (key === 'getPathForFile') return `/drop/${unchecked<{ name: string }>(args[0]).name}`;
    const result = results[key];
    return Promise.resolve(typeof result === 'function' ? callable(result)(...args) : result);
  };
  const read = (key: string): unknown => (key in own ? own[key] : (...args: unknown[]) => call(key, args));
  Reflect.set(win, 'api', new Proxy(own, { get: (_target, key) => (typeof key === 'string' ? read(key) : undefined) }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
}

/** Takes the world away. */
export function removeTerminalWorld(): void {
  const win = window as WorldWindow;
  for (const name of ['Terminal', 'FitAddon', 'SearchAddon', 'WebLinksAddon', 'UnicodeGraphemesAddon', 'WebglAddon', 'AppTheme', 'api'] as const) Reflect.deleteProperty(win, name);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
}

/** A fake terminal as the code under test takes it: xterm's, of which the fake has what the manager calls. */
export const xtermOf = (fake: FakeTerminal): Terminal => unchecked<Terminal>(fake);
