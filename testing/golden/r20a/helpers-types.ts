// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page and the driver of the Projects view's helpers golden (helpers.fixtures.ts).
/// <reference lib="dom" />

type Json = Record<string, unknown>;

export interface Consts {
  projectsUi: Json & { navigationByProject: Map<string, Json> };
  PICONS: Record<string, (size?: number) => string>;
  PROJECT_WORKSPACE_TABS: Set<string>;
  PLAN_TABS: Set<string>;
  GROUP_STATE_ORDER: string[];
  GROUP_STATE_LABEL: Record<string, string>;
  PROJECT_DOT_STATES: string[];
}

export interface World {
  effects: unknown[];
  /** Names of optional members that are absent (a `typeof x === 'function'` guard sees undefined). */
  omit: Set<string>;
  running: Set<string>;
  stopped: Set<string>;
  dismissible: Set<string>;
  woke: Set<string>;
  schedules: Record<string, Array<{ enabled?: boolean }>>;
  cachedProjectTree: Json | null | undefined;
  cachedProjectTreeAll: Json | null | undefined;
  showArchived: boolean;
  searchMatchIds: Set<string> | null;
  activeSessionId: string | null;
  activePtyIds: Set<string>;
  attentionSessions: Set<string> | undefined;
  responseReadySessions: Set<string> | undefined;
  sessionBusyState: Map<string, boolean> | undefined;
  sessionSubagentState: Map<string, boolean> | undefined;
  openSessions: Map<string, { session?: Json }> | undefined;
  tasksByPath: Map<string, Json>;
  sidebarBridge: unknown;
  sessionMap: Map<string, Json>;
  [member: string]: unknown;
}

export interface Started {
  done: Promise<unknown>;
}

export interface Driver {
  world: World;
  document: Document;
  /** What the legacy file declared with const: its state and constants. */
  consts: Consts;
  /** A helper by its global name; the result once it settled. */
  call(fn: string, ...args: unknown[]): Promise<unknown>;
  /** A synchronous call, no waiting. */
  callSync(fn: string, ...args: unknown[]): unknown;
  /** Dispatch a DOM event on an element, then let promises settle. */
  fire(el: Element, type: string, init?: Json): Promise<void>;
  click(el: Element): Promise<void>;
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  setPlatform(platform: string): void;
  html(node: Node | null): unknown;
  storage(): { local: Record<string, string>; session: Record<string, string> };
  snap(label: string, extra?: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  run(d: Driver): Promise<void>;
}
