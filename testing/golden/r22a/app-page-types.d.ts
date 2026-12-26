// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the main page's goldens (app-page.js, scenarios.js, scenarios-ui.js): declarations only.
/// <reference lib="dom" />

import type { Golden, LegacyEnv, NormalizeOptions, PageWindow } from '../types';

/** A session row as getProjects gives it. */
export interface SessionRow {
  sessionId: string;
  summary: string;
  firstPrompt: string;
  name: string | null;
  aiTitle: string | null;
  slug: string | null;
  projectPath: string;
  runtime: string;
  starred: number;
  archived: number;
  messageCount: number;
  modified: string;
  created: string;
}

export interface Folder {
  folder: string;
  projectPath: string;
  sessions: SessionRow[];
}

export interface Track {
  sessions?: SessionRow[];
  [key: string]: unknown;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  folders: unknown[];
  sessions: SessionRow[];
  tracks: Track[];
}

export interface ProjectTree {
  projects?: Project[];
}

/** What a scenario changes between steps: the fixture the fake api answers from. */
export interface AppConfig {
  folders: Folder[];
  tree: ProjectTree;
  active: string[];
  terminals: unknown[];
  settings: Record<string, unknown>;
  effective: Record<string, unknown>;
  tail: unknown;
  states: unknown[];
  processUsage: unknown;
  usage: unknown;
  codexUsage: unknown;
  catalogClis?: unknown[];
  searchError: string | null;
  hidden?: boolean;
  search(kind: string, query: string, titlesOnly?: boolean): unknown;
  openTerminal(id: string): unknown;
  stopSession(id: string): unknown;
}

export interface AppPageOptions {
  /** default 'legacy' */
  variant?: 'legacy' | 'converted';
  /** run the 'converted' variant even while legacy/app.js exists */
  force?: boolean;
  /** the window (default 'main') */
  mode?: 'main' | 'project' | 'session' | 'note' | 'compare' | 'gitfile';
  /** the project of a project window (default 'p1') */
  projectId?: string;
  /** the tab a project window opens on (default 'overview') */
  tab?: string;
  /** the session of a session window (default 'S1') */
  sessionId?: string;
  sessionPath?: string;
  /** what getProjects answers (folder(...) rows) */
  folders?: Folder[];
  /** what getProjectTree answers ({ projects: [project(...)] }) */
  tree?: ProjectTree;
  /** the sessions with a running PTY (getActiveSessions) */
  active?: string[];
  /** getActiveTerminals */
  terminals?: unknown[];
  /** getSetting answers by key (global, searchTitlesOnly...) */
  settings?: Record<string, unknown>;
  /** getSessionStates */
  states?: unknown[];
  /** getSessionMessages' tail */
  tail?: unknown;
  /** getProcessUsage */
  processUsage?: unknown;
  /** getUsage */
  usage?: unknown;
  /** getCodexUsage */
  codexUsage?: unknown;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  /** what confirm() answers (default true) */
  confirm?: boolean;
  /** document.hidden at load */
  hidden?: boolean;
  /** more fixture answers (openTerminal, stopSession, search...) */
  cfg?: Partial<AppConfig>;
  /** keep what the scripts called while loading in the first snapshot */
  keepLoad?: boolean;
  /** let the boot finish (default true: loadProjects and the restore flow) */
  settle?: boolean;
  /**
   * window.open('about:blank', ...) (what the sidebar bridge takes at creation) returns a second jsdom window, as the
   * detached sidebar's window (r22b keyboard golden); page.detach() then clicks #sidebar-detach-btn. Off: window.open
   * is jsdom's.
   */
  sidebarWindow?: boolean;
}

/** The functions the app shell publishes on window, as the scenarios call them. */
export interface AppGlobals {
  openSession(session: unknown): unknown;
  showSession(sessionId: string): unknown;
  launchNewSession(target: object, overrides?: object | null, options?: object): unknown;
  leaveOutOfSearch(session: { sessionId: string }): unknown;
  markUnread(sessionId: string): unknown;
  clearUnread(sessionId: string): unknown;
  clearNotifications(sessionId: string): unknown;
  openNewSession(target: { projectPath: string }): unknown;
}

export type AppWindow = PageWindow & AppGlobals;

export interface SnapOptions {
  state?: boolean;
  storage?: boolean;
  htmlOptions?: NormalizeOptions;
}

/** The page's own state (app-page.js `state`). */
export type PageState = { window: string } & Record<string, unknown>;

/** What loadAppPage resolves to. */
export interface AppPage {
  env: LegacyEnv;
  w: PageWindow;
  doc: Document;
  cfg: AppConfig;
  snap(regions?: string[], options?: SnapOptions): Record<string, unknown>;
  call(fn: (w: AppWindow) => unknown): Promise<unknown>;
  setHidden(hidden: boolean): Promise<void>;
  listeners(names: string[]): Record<string, number>;
  key(k: string, init?: KeyboardEventInit, target?: string | Element): Promise<void>;
  tick(ms: number): Promise<void>;
  state(): PageState;
  termLog: string[];
  terminals: object[];
  loadReport: { skipped: string[]; missing: string[]; errors: string[] };
  variant: 'legacy' | 'converted';
  mode: string;
  child(): PageWindow | null;
  press(where: 'main' | 'child', k: string, init?: KeyboardEventInit & { _handled?: boolean }, target?: string | Element | null): Promise<boolean>;
  detach(): Promise<void>;
  findInPage(selector: string): Element | null;
  activeElementInPage(): Element | null;
  eval(code: string): unknown;
  sessionOf(id: string): unknown;
  emit(method: string, ...args: unknown[]): Promise<number>;
  close(): void;
}

/** Takes one step of a scenario. */
export type AddStep = (name: string, regions?: string[], extra?: object, options?: SnapOptions) => void;

export type ScenarioBody = (page: AppPage, add: AddStep) => Promise<void>;

export type Scenario = (golden: Golden, variant?: AppPageOptions['variant']) => Promise<{ steps: object[] }>;
