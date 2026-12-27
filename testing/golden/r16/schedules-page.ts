// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the schedule scenarios (schedules.fixtures.ts) run in: the demo data, the stubs both sides install and how a scenario drives them.
/// <reference lib="dom" />

import { isList, fieldsIn } from '../../../src/common/unknown-values';

interface DemoTrack {
  id: string;
  name: string;
  status?: string;
}

interface DemoProject {
  id: string;
  name: string;
  status?: string;
  tracks?: DemoTrack[];
  schedules?: DemoSchedule[];
}

interface DemoSchedule {
  id: string;
  name: string;
  prompt?: string;
  every: string;
  atHour?: number | null;
  atMinute?: number | null;
  weekday?: number | null;
  cron?: string | null;
  enabled: boolean;
  catchUp?: boolean;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  cli?: string | null;
  sourceFile?: string | null;
  lastRunAt?: string | null;
  sessionConfig?: Record<string, Record<string, unknown>>;
}

/** The arguments of showScheduleDialog. */
interface DialogArgs {
  schedule?: DemoSchedule | null;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  project?: DemoProject | null;
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  /** A page function by its global name (the legacy global, or the facade); awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** showScheduleDialog, inside what an interaction is (act for React). */
  open(args: DialogArgs): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string, mods?: { metaKey?: boolean; ctrlKey?: boolean }): Promise<void>;
  /** Tick or untick a checkbox and fire its change event. */
  check(selector: string, on: boolean): Promise<void>;
  /** Move the fake clock (runs the timers due). */
  tick(ms: number): Promise<void>;
  /** Let pending promises run. */
  settle(): Promise<void>;
  /** Call the listeners of an on* subscription of window.api. */
  emit(method: string, ...args: unknown[]): Promise<void>;
  /** A new <button> of the page, with `html` inside. */
  button(html?: string): unknown;
  /** The normalized outer HTML of an element of the page. */
  outer(element: unknown): string;
  /** Record what a window-level keydown listener sees (does Escape reach it?). */
  listenWindowKeydown(): void;
  /** The items showContextMenu got last. */
  menu(): unknown[];
  /** The session settings form stub's controls. */
  form(): { change(values: Record<string, unknown>): void; mounts(): number };
  /** Record the dialog's HTML, the api calls, effects, dialogs and console since the last snap, the focused element. */
  snap(label: string): void;
  /** Record a value (a function's result) in the steps. */
  record(label: string, value: unknown): void;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  /** What confirm() answers (default true). */
  confirm?: boolean;
  run: (d: Driver) => Promise<void>;
}

// --- Demo data ---

export const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

export const HOME = '/work/demo';

export const SHOP = `${HOME}/shop`;

const TRACKS: DemoTrack[] = [
  { id: 't1', name: 'Web <UI>', status: 'active' },
  { id: 't2', name: 'Old & done', status: 'done' },
  { id: 't3', name: 'Api', status: 'active' },
];

export const PROJECT: DemoProject = { id: 'p1', name: 'Demo <app>', status: 'active', tracks: TRACKS };

export const PROJECT_DONE: DemoProject = { id: 'p2', name: 'Finished', status: 'done', tracks: [{ id: 't9', name: 'Last', status: 'active' }] };

export const FOLDER_DAILY: DemoSchedule = {
  id: 's1',
  name: 'Morning <digest>',
  prompt: 'Summarize & report\nthe news',
  every: 'day',
  atHour: 9,
  atMinute: 0,
  weekday: null,
  cron: null,
  enabled: true,
  catchUp: false,
  projectId: null,
  trackId: null,
  cwd: SHOP,
  cli: null,
  lastRunAt: '2026-01-01T08:00:00.000Z',
  sessionConfig: {},
};

export const FOLDER_OFF: DemoSchedule = {
  id: 's2',
  name: 'Weekly review',
  prompt: 'Review the week',
  every: 'week',
  atHour: 17,
  atMinute: 30,
  weekday: 5,
  cron: null,
  enabled: false,
  catchUp: true,
  projectId: null,
  trackId: null,
  cwd: SHOP,
  cli: 'claude',
  lastRunAt: null,
  sessionConfig: { claude: { model: 'opus' } },
};

export const PROJECT_HOURLY: DemoSchedule = {
  id: 's3',
  name: 'Hourly check',
  prompt: 'Check the build',
  every: 'hour',
  atHour: null,
  atMinute: 15,
  weekday: null,
  cron: null,
  enabled: true,
  catchUp: false,
  projectId: 'p1',
  trackId: null,
  cwd: null,
  cli: null,
  lastRunAt: 'not a date',
  sessionConfig: {},
};

export const TRACK_WEEKDAYS: DemoSchedule = {
  id: 's4',
  name: 'Track standup',
  prompt: 'Stand up',
  every: 'weekdays',
  atHour: 8,
  atMinute: 45,
  weekday: null,
  cron: null,
  enabled: true,
  catchUp: false,
  projectId: 'p1',
  trackId: 't1',
  cwd: null,
  cli: 'codex',
  lastRunAt: '2025-12-31T08:45:00.000Z',
  sessionConfig: {},
};

export const TRACK_DONE_SCHEDULE: DemoSchedule = {
  id: 's5',
  name: 'On a done track',
  prompt: 'x',
  every: '15m',
  atHour: null,
  atMinute: null,
  weekday: null,
  cron: null,
  enabled: true,
  catchUp: false,
  projectId: 'p1',
  trackId: 't2',
  cwd: null,
  cli: null,
  lastRunAt: null,
  sessionConfig: {},
};

export const CRON_FILE: DemoSchedule = {
  id: 's6',
  name: 'From a file',
  prompt: 'Read .axiboard/schedules/nightly.md',
  every: 'cron',
  atHour: null,
  atMinute: null,
  weekday: null,
  cron: '30 2 * * 1-5',
  enabled: true,
  catchUp: false,
  projectId: null,
  trackId: null,
  cwd: SHOP,
  cli: 'gemini',
  sourceFile: '.axiboard/schedules/nightly.md',
  lastRunAt: null,
  sessionConfig: {},
};

export const NEVER_DUE: DemoSchedule = {
  id: 's7',
  name: 'Impossible',
  prompt: 'x',
  every: 'cron',
  atHour: null,
  atMinute: null,
  weekday: null,
  cron: '0 0 31 2 *',
  enabled: true,
  catchUp: false,
  projectId: null,
  trackId: null,
  cwd: SHOP,
  cli: null,
  lastRunAt: null,
  sessionConfig: {},
};

export const ALL_SCHEDULES: DemoSchedule[] = [FOLDER_DAILY, FOLDER_OFF, PROJECT_HOURLY, TRACK_WEEKDAYS, TRACK_DONE_SCHEDULE, CRON_FILE, NEVER_DUE];

export const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex <beta>', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];

// --- The stubs both sides install on the page ---

/** The page's window, whose globals are reached by name. */
export type Win = Window & typeof globalThis;

export interface Hold {
  menu: unknown[];
  mounts: { runtime: string; onChange: (values: Record<string, unknown>) => void; current: Record<string, unknown> }[];
}

/** A value as the goldens keep it: functions named, DOM nodes tagged, nothing cyclic. */
export function plain(value: unknown, seen: unknown[] = []): unknown {
  if (typeof value === 'function') return '[fn]';
  if (value === undefined) return '[undefined]';
  if (value === null || typeof value !== 'object') return value;
  if (seen.includes(value)) return '[circular]';
  const node = value as { nodeType?: unknown; nodeName?: unknown };
  if (typeof node.nodeType === 'number' && typeof node.nodeName === 'string') return `[node ${node.nodeName}]`;
  const next = [...seen, value];
  if (isList(value)) return value.map((v) => plain(v, next));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(fieldsIn(value))) if (v !== undefined) out[key] = plain(v, next);
  return out;
}

// --- Canned answers ---

export const deferred = () => {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

interface ContextArgs {
  cwd?: string;
  projectId?: string;
  trackId?: string | null;
  cli?: string | null;
}

/** The folder of a context asked without one: its project's, or its Track's. */
function placeFolder(place: ContextArgs): string {
  const track = place.trackId ? `-${place.trackId}` : '';
  return `${HOME}/${place.projectId || 'p'}${track}`;
}

/** The answers of the dialog's api calls: a folder or a project's context, harnesses, defaults, saves. */
export function dialogResults(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    getHarnesses: () => Promise.resolve(HARNESSES),
    getScheduleContext: (place: ContextArgs) =>
      Promise.resolve({
        target: { projectPath: place.cwd || placeFolder(place) },
        runtime: place.cli || 'claude',
      }),
    getEffectiveSettings: () => Promise.resolve({ permissionMode: 'plan', chrome: false, model: 'folder-model' }),
    listSchedules: () => Promise.resolve([FOLDER_DAILY]),
    createSchedule: () => Promise.resolve({ id: 'new', ok: true }),
    updateSchedule: () => Promise.resolve({ ok: true }),
    deleteSchedule: () => Promise.resolve({ ok: true }),
    resolveScheduleLaunch: () => Promise.resolve({ schedule: FOLDER_DAILY, target: { projectPath: SHOP }, runtime: 'claude' }),
    ...extra,
  };
}

export const SAVE = '.new-session-start-btn';

export const CANCEL = '.new-session-cancel-btn';

export const DELETE = '.sd-delete-btn';

export const PRESET = (every: string) => `.sd-preset[data-every="${every}"]`;
