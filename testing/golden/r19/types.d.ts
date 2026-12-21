// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Types of the session window's golden page (session-window-page.js) and of its scenarios. Declarations only:
// import('./types').X.

import type { PageElement, PageEnv, PageDocument } from '../r18a/types';

/** A map of the page. Like its elements, what a scenario looks up in it is there. */
export type PageLookup<V> = { get(key: string): V } & Map<string, V>;

export interface WindowSession {
  sessionId: string;
  name?: string;
  summary?: string;
  projectPath?: string;
  runtime?: string;
  type?: string;
  projectId?: string | null;
  trackId?: string | null;
  archived?: number;
}

/** A session getSessionStates answers. */
export type MainState = WindowSession & { exited?: boolean };

/** What openTerminal and openRawTerminalSession answer. */
export interface TerminalResult {
  ok: boolean;
  reattached?: boolean;
  mcpActive?: boolean;
  error?: string;
}

export interface TermSize {
  cols: number;
  rows: number;
}

/** The stand-in xterm of a session. */
export interface WindowTerminal extends TermSize {
  options: { disableStdin: boolean };
  textarea: PageElement;
  pending: { data: string; done?: () => void }[];
  reset(): unknown;
  write(data: string, done?: () => void): void;
  focus(): void;
  resize(cols: number, rows: number): void;
  onResize?(listener: (size: TermSize) => void): { dispose(): void };
  resizeListeners(): number;
  parse(): void;
}

/** An element whose box a scenario sets: jsdom has no geometry. */
export type RectElement = PageElement & { __rect?: { width: number; height: number } };

/** An openSessions entry, with what the session-window scripts keep on it. */
export interface WindowEntry {
  session: WindowSession;
  element: RectElement;
  terminal: WindowTerminal;
  closed: boolean;
  shadow?: boolean;
  replaying?: boolean;
  reattaching?: boolean;
  unfitted?: boolean;
  replayTimer?: number;
  popOutPlaceholder?: PageElement | null;
  popOutFocusGuard?: unknown;
}

export type TileTree =
  | { session: string; split?: undefined; ratio?: undefined; a?: undefined; b?: undefined }
  | { session?: undefined; split?: string; ratio?: number; a: TileTree; b: TileTree };

export interface TileLayout {
  id: string;
  scope: string;
  tree: TileTree;
}

export interface TileStore {
  all(): TileLayout[];
  drop(id: string): void;
  set(id: string, tree: TileTree, scope: string): void;
}

export interface LaunchProject {
  projectPath?: string;
  name?: string;
}

export interface MenuEntry {
  label: string;
  icon?: string;
  onClick(): unknown;
}

export type SessionKey = 'launchNewSession' | 'openRawTerminalSession' | 'showSession' | 'navigateSession';

/** The window of the page: the stand-ins of app.js and its neighbours, and what the two scripts declare. */
export interface SessionWindow {
  eval(code: string): unknown;
  document: PageDocument;
  Map: MapConstructor;
  Set: SetConstructor;
  Event: typeof Event;
  Error: ErrorConstructor;
  HTMLElement: typeof HTMLElement;
  setTimeout(callback: () => unknown, ms?: number): number;
  requestAnimationFrame(callback: () => unknown): number;
  /** The fake window.api; a scenario takes its parts away. */
  get api(): { openTerminal(...args: unknown[]): Promise<TerminalResult | undefined> };
  set api(value: Record<string, unknown> | undefined);

  // ---- app state ----
  PROJECT_WINDOW: { projectId: string };
  activePtyIds: Set<string>;
  openSessions: PageLookup<WindowEntry>;
  sessionMap: PageLookup<WindowSession>;
  terminalWriteBuffers: Map<string, { timerId: number; rafId: number }>;
  activeSessionId: string | null;
  tileState: { scope: string; tree: TileTree | null };
  ICONS: { popOut(size?: number): string };
  terminalGpu: { hold(id: string, on: boolean, terminal?: unknown): unknown };

  // ---- what app.js, dialogs.js, terminal-manager, tile-view and the others give ----
  showSession(id: string): unknown;
  openSession(session: WindowSession): Promise<void>;
  launchNewSession(project: LaunchProject, options?: { model?: string } | null, extra?: { focus?: boolean; label?: string } | null): Promise<unknown>;
  openRawTerminalSession(session?: Partial<WindowSession> | null, options?: { show?: boolean } | null): Promise<TerminalResult>;
  navigateSession(...args: unknown[]): unknown;
  loadProjects(): Promise<void>;
  persistedTerminalSessions(): WindowSession[];
  flushTerminalBuffer(id: string): unknown;
  destroySession(id: string, options?: unknown): unknown;
  createTerminalEntry(session: WindowSession): WindowEntry;
  safeFit(entry: WindowEntry): unknown;
  setSessionMcpActive(id: string, on: boolean): unknown;
  setupWindowPin(button: PageElement): unknown;
  tileIds(tree: TileTree | null | undefined): string[];
  graftTile(tree: TileTree, anchor: string, sub: TileTree): TileTree;
  tileStore(): TileStore;
  newTileLayoutId(): string;
  tileCurrentId(id: string): string;
  removeFromSplit?(id: string): unknown;
  placeTileSplit?(first: string, second: string): unknown;
  refreshTileView(): unknown;
  syncTileLayout(id: string): unknown;
  refreshTileHeaderButtons(): unknown;
  overviewDock(): TileTree | null;
  saveOverviewDock(tree: TileTree | null): unknown;
  isSessionOverviewOpen(): boolean;
  refreshSessionOverview(): unknown;

  // ---- session-window.js ----
  beginTerminalReplay(entry?: { session?: { sessionId?: string } } | null): void;
  endTerminalReplay(entry?: WindowEntry, result?: TerminalResult | null): void;
  holdTerminalReplies(entry: WindowEntry): void;
  releaseTerminalReplies(entry: WindowEntry): void;
  muteTerminalInput(entry: WindowEntry): void;
  readSessionRekeys(): string[][];
  rememberSessionRekey(from: unknown, to: unknown): void;
  currentSessionId(id: string): string;
  dropStaleWindowLayouts(isStale: (scope: string) => boolean): void;
  startSessionWindow(): Promise<unknown>;

  // ---- session-window-host.js ----
  sessionWindowsHere(): boolean;
  popOutSession(id: string): unknown;
  showSessionWindow(id: string): void;
  bringBackSession(id: string): Promise<unknown>;
  reattachHere(id: string): Promise<unknown>;
  markUnfitted(entry?: WindowEntry | null): void;
  sessionWindowMenuItems(session?: Partial<WindowSession> | null): MenuEntry[];
}

export type MakeEntry = (id: string, extra?: Partial<WindowSession>, more?: { cols?: number; rows?: number; closed?: boolean }) => WindowEntry;
export type Know = (id: string, extra?: Partial<WindowSession>) => WindowSession;

/** The page's env, with what this page reads of it and keeps on it. */
export type WindowEnv = PageEnv<SessionWindow> & {
  clock: { tick(ms: number): void; pending(): number };
  fake: {
    setResult(method: string, result: () => Promise<unknown>): void;
    listeners(method: string): unknown[];
  };
  sessionStorage: Storage & { dump(): Record<string, string> };
  console: { level: string; args: string[] }[];
  __tools: { makeEntry: MakeEntry; know: Know };
  __original: Record<SessionKey, unknown>;
};

export interface SessionWindowPageOptions {
  /** the kind of window (default 'main'); 'session' opens ?sessionWindow=<sessionId> */
  window?: 'main' | 'project' | 'session';
  /** the session of a session window (default 'S1') */
  sessionId?: string;
  /** the page's address, instead of the one `window` makes */
  url?: string;
  /** load session-window-host.js too (default false) */
  host?: boolean;
  /** load session-window-host.js without session-window.js */
  hostOnly?: boolean;
  /** keep what the scripts called while loading in the first snapshot */
  keepLoad?: boolean;
  /** the layouts the tile store holds at load */
  layouts?: TileLayout[];
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  /** stand-ins to leave out (the page does not have them): 'tileStore', 'setupWindowPin', 'graftTile'... */
  without?: string[];
  /** activeSessionId at load */
  active?: string | null;
}

/** What the scenarios change in what the stand-ins say and do. */
export interface WindowConfig {
  /** getSessionStates' answer */
  states: MainState[] | null;
  statesCall: null | (() => Promise<MainState[] | null>);
  /** persistedTerminalSessions' answer */
  persisted: WindowSession[];
  /** the answer of closeSessionWindow */
  closes: boolean;
  run: (...args: unknown[]) => Promise<boolean>;
  openTerminal: (...args: unknown[]) => Promise<TerminalResult | undefined>;
  /** what the page's openSession does */
  openMode: 'ok' | 'closed' | 'none' | 'throw';
  /** what openRawTerminalSession answers */
  rawResult: TerminalResult;
  launch: 'id' | 'none';
  /** tileCurrentId's re-keys */
  tileRekeys: Record<string, string>;
  /** the tile store's layouts */
  layouts: TileLayout[];
  /** the overview's dock tree */
  dock: TileTree | null;
  overviewOpen: boolean;
  hidden: boolean;
}

export type SessionWindowPage = Awaited<ReturnType<typeof import('./session-window-page').loadSessionWindowPage>>;

/** One step of a scenario's golden. */
export interface Step {
  step: string;
  [key: string]: unknown;
}

export type AddStep = (name: string, extra?: Record<string, unknown>, selector?: string) => void;
export type Body = (page: SessionWindowPage, add: AddStep) => Promise<void>;
