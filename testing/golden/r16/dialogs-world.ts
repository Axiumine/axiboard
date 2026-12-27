// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the dialog scenarios (dialogs.fixtures.ts) run in: the state of the page, the driver both sides implement, and the demo data.

import { fieldOf } from '../../../src/common/unknown-values';

interface DemoProject {
  projectPath: string;
  projectId?: string;
  trackId?: string | null;
}

interface DemoSession {
  sessionId: string;
  projectPath: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  runtime?: string;
  projectId?: string;
  trackId?: string | null;
  type?: string;
}

/** What a scenario asks the driver to call. */
export type Op =
  | { op: 'newSession'; project: DemoProject; runtime?: string; overrides?: Record<string, unknown>; onStart?: boolean }
  | { op: 'resume'; session: DemoSession; resumeWith?: boolean }
  | { op: 'addProject'; onAdded?: boolean | 'not-a-function' }
  | { op: 'popover'; project: DemoProject; anchor?: { top: number; bottom: number; left: number }; viewport?: { width: number; height: number } }
  | { op: 'launchTerminal'; project: DemoProject; show?: boolean; noOptions?: boolean }
  | { op: 'openRaw'; session: DemoSession; show?: boolean; noOptions?: boolean }
  | { op: 'fork'; session: DemoSession; project: DemoProject }
  | { op: 'resolveDefaults'; project: DemoProject }
  | { op: 'runtimeLabel'; runtime?: string | null };

/** The state the page's own scripts keep, which the helpers read and change. */
interface World {
  /** Every call to a function the dialogs do not define, with its arguments. */
  effects: unknown[];
  openSessions: Map<string, Entry>;
  pendingSessions: Map<string, unknown>;
  sessionMap: Map<string, unknown>;
  cachedProjects: unknown[];
  cachedAllProjects: unknown[];
  entries: Entry[];
  /** Record a call to a function the dialogs do not define. */
  rec(fn: string, ...args: unknown[]): void;
  /** window members to define before the page's scripts run. */
  globals(): Record<string, unknown>;
  /** The state as plain data. */
  state(): unknown;
  /** A terminal entry as createTerminalEntry makes it. */
  makeEntry(sessionId: string): Entry;
}

interface Entry {
  sessionId: string;
  closed?: boolean;
  writes: string[];
  terminal: { write(text: string): void };
}

const clone = (value: unknown): unknown => JSON.parse(JSON.stringify(value === undefined ? null : value));

export function createWorld(): World {
  const effects: unknown[] = [];
  const rec = (fn: string, ...args: unknown[]) => {
    effects.push({ fn, args: clone(args) });
  };
  const entries: Entry[] = [];
  const world: World = {
    effects,
    rec,
    openSessions: new Map(),
    pendingSessions: new Map(),
    sessionMap: new Map(),
    cachedProjects: [],
    cachedAllProjects: [],
    entries,
    makeEntry(sessionId) {
      const writes: string[] = [];
      const entry: Entry = {
        sessionId,
        writes,
        terminal: {
          write: (text) => {
            writes.push(text);
          },
        },
      };
      entries.push(entry);
      return entry;
    },
    globals() {
      let n = 0;
      return {
        openSessions: world.openSessions,
        pendingSessions: world.pendingSessions,
        sessionMap: world.sessionMap,
        cachedProjects: world.cachedProjects,
        cachedAllProjects: world.cachedAllProjects,
        crypto: { randomUUID: () => `term-${++n}` },
        launchNewSession: (project: unknown, options: unknown) => {
          rec('launchNewSession', project, options);
        },
        openSession: (session: unknown, options: unknown) => {
          rec('openSession', session, options);
        },
        loadProjects: () => {
          rec('loadProjects');
          return Promise.resolve();
        },
        refreshSidebar: (...args: unknown[]) => {
          rec('refreshSidebar', ...args);
        },
        pollActiveSessions: () => {
          rec('pollActiveSessions');
        },
        injectPendingIntoTree: (session: unknown) => {
          rec('injectPendingIntoTree', session);
        },
        showSession: (sessionId: string) => {
          rec('showSession', sessionId);
        },
        persistTerminalSession: (session: unknown) => {
          rec('persistTerminalSession', session);
        },
        createTerminalEntry: (session: { sessionId: string }) => {
          rec('createTerminalEntry', session);
          return world.makeEntry(session.sessionId);
        },
        endTerminalReplay: (entry: Entry, result: unknown) => {
          rec('endTerminalReplay', { sessionId: entry.sessionId, closed: entry.closed }, result);
        },
        rec,
      };
    },
    state() {
      return clone({
        openSessions: [...world.openSessions.keys()],
        pendingSessions: [...world.pendingSessions.entries()],
        sessionMap: [...world.sessionMap.entries()],
        cachedProjects: world.cachedProjects,
        cachedAllProjects: world.cachedAllProjects,
        entries: entries.map((e) => ({ sessionId: e.sessionId, closed: e.closed ?? null, writes: e.writes })),
      });
    },
  };
  return world;
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  world: World;
  /** Call a function under test; its outcome (value or rejection) is in the result list. */
  call(op: Op): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string, mods?: { ctrlKey?: boolean; metaKey?: boolean }): Promise<void>;
  dispatch(selector: string, type: string): Promise<void>;
  /** Move the fake clock. */
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  /** Change what a window.api method answers from now on. */
  setResult(method: string, result: unknown): void;
  /** Make a page function go away (a `typeof f === 'function'` guard then fails). */
  removeGlobal(name: string): void;
  /** Record the dialogs' HTML, api calls, effects and the world since the last snap, the focused element. */
  snap(label: string): void;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

/** The step record both sides build. */
export function stepOf(
  label: string,
  parts: {
    overlayHtml: string[];
    addProjectHtml: string[];
    popoverHtml: string[];
    calls: unknown[];
    effects: unknown[];
    world: unknown;
    focus: string | null;
  },
) {
  const [formHtml] = normalizeIds(parts.overlayHtml.join('\n'));
  return {
    label,
    overlayHtml: parts.overlayHtml.length ? formHtml : null,
    overlays: parts.overlayHtml.length,
    addProjectHtml: parts.addProjectHtml.length ? parts.addProjectHtml.join('\n') : null,
    addProjectOverlays: parts.addProjectHtml.length,
    popoverHtml: parts.popoverHtml.length ? parts.popoverHtml.join('\n') : null,
    popovers: parts.popoverHtml.length,
    calls: parts.calls,
    effects: parts.effects,
    world: parts.world,
    focus: parts.focus,
  };
}

/** Numbers the uid of the form's field ids by first appearance. */
function normalizeIds(...texts: string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) =>
    text.replace(/session-config-(\d+)-/g, (_all, uid: string) => {
      if (!seen.has(uid)) seen.set(uid, seen.size + 1);
      return `session-config-#${seen.get(uid)}-`;
    }),
  );
}

export const PROJECT: DemoProject = { projectPath: '/work/demo/shop' };

export const TRACK_PROJECT: DemoProject = { projectPath: '/work/demo/shop', projectId: 'p1', trackId: 't1' };

export const TAG_PROJECT: DemoProject = { projectPath: '/work/<demo> & "co"/it\'s' };

export const SESSION: DemoSession = { sessionId: 'abcdef123456', projectPath: '/work/demo/shop', name: 'Daily <check> & "go"' };

export const EFFECTIVE = { permissionMode: 'plan', model: 'opus', chrome: true, addDirs: '/work/demo/docs', codexSandbox: 'workspace-write', hiddenProjects: ['/x'] };

export const settings = (value: unknown) => ({ getEffectiveSettings: () => Promise.resolve(value) });

export const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Co<dex> & "x"', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];

export const harnesses = (list: unknown) => ({ getHarnesses: () => Promise.resolve(list) });

export const FIELD = (key: string) => `[data-config-field="${key}"]`;

export const MORE = '.session-config-more-toggle';

export const START = '.new-session-start-btn';

export const CANCEL = '.new-session-cancel-btn';

export const BODY = 'body';

/** An outcome as the scenario's result list keeps it. */
export async function outcomeOf(run: () => unknown): Promise<unknown> {
  try {
    return { value: clone(await run()) };
  } catch (error) {
    return { rejected: fieldOf(error, 'message') };
  }
}
