// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the scheduled tasks (legacy/schedules.js) are captured and
// compared with: made-up demo data and the steps to drive its functions and
// its dialog, written once against an abstract Driver. The legacy capture
// (schedules.capture.test.ts) runs them on schedules.js and writes the
// goldens; the React twin (src/renderer/views/schedules/schedules.golden.test.tsx)
// runs the same steps and must match them.
/// <reference lib="dom" />

export interface DemoTrack { id: string; name: string; status?: string }
export interface DemoProject {
  id: string;
  name: string;
  status?: string;
  tracks?: DemoTrack[];
  schedules?: DemoSchedule[];
}
export interface DemoSchedule {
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
export interface DialogArgs {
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

export const TRACKS: DemoTrack[] = [
  { id: 't1', name: 'Web <UI>', status: 'active' },
  { id: 't2', name: 'Old & done', status: 'done' },
  { id: 't3', name: 'Api', status: 'active' },
];
export const PROJECT: DemoProject = { id: 'p1', name: 'Demo <app>', status: 'active', tracks: TRACKS };
export const PROJECT_DONE: DemoProject = { id: 'p2', name: 'Finished', status: 'done', tracks: [{ id: 't9', name: 'Last', status: 'active' }] };

export const FOLDER_DAILY: DemoSchedule = {
  id: 's1', name: 'Morning <digest>', prompt: 'Summarize & report\nthe news', every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null,
  enabled: true, catchUp: false, projectId: null, trackId: null, cwd: SHOP, cli: null, lastRunAt: '2026-01-01T08:00:00.000Z', sessionConfig: {},
};
export const FOLDER_OFF: DemoSchedule = {
  id: 's2', name: 'Weekly review', prompt: 'Review the week', every: 'week', atHour: 17, atMinute: 30, weekday: 5, cron: null,
  enabled: false, catchUp: true, projectId: null, trackId: null, cwd: SHOP, cli: 'claude', lastRunAt: null, sessionConfig: { claude: { model: 'opus' } },
};
export const PROJECT_HOURLY: DemoSchedule = {
  id: 's3', name: 'Hourly check', prompt: 'Check the build', every: 'hour', atHour: null, atMinute: 15, weekday: null, cron: null,
  enabled: true, catchUp: false, projectId: 'p1', trackId: null, cwd: null, cli: null, lastRunAt: 'not a date', sessionConfig: {},
};
export const TRACK_WEEKDAYS: DemoSchedule = {
  id: 's4', name: 'Track standup', prompt: 'Stand up', every: 'weekdays', atHour: 8, atMinute: 45, weekday: null, cron: null,
  enabled: true, catchUp: false, projectId: 'p1', trackId: 't1', cwd: null, cli: 'codex', lastRunAt: '2025-12-31T08:45:00.000Z', sessionConfig: {},
};
export const TRACK_DONE_SCHEDULE: DemoSchedule = {
  id: 's5', name: 'On a done track', prompt: 'x', every: '15m', atHour: null, atMinute: null, weekday: null, cron: null,
  enabled: true, catchUp: false, projectId: 'p1', trackId: 't2', cwd: null, cli: null, lastRunAt: null, sessionConfig: {},
};
export const CRON_FILE: DemoSchedule = {
  id: 's6', name: 'From a file', prompt: 'Read .axiboard/schedules/nightly.md', every: 'cron', atHour: null, atMinute: null, weekday: null, cron: '30 2 * * 1-5',
  enabled: true, catchUp: false, projectId: null, trackId: null, cwd: SHOP, cli: 'gemini', sourceFile: '.axiboard/schedules/nightly.md', lastRunAt: null, sessionConfig: {},
};
export const NEVER_DUE: DemoSchedule = {
  id: 's7', name: 'Impossible', prompt: 'x', every: 'cron', atHour: null, atMinute: null, weekday: null, cron: '0 0 31 2 *',
  enabled: true, catchUp: false, projectId: null, trackId: null, cwd: SHOP, cli: null, lastRunAt: null, sessionConfig: {},
};

export const ALL_SCHEDULES: DemoSchedule[] = [FOLDER_DAILY, FOLDER_OFF, PROJECT_HOURLY, TRACK_WEEKDAYS, TRACK_DONE_SCHEDULE, CRON_FILE, NEVER_DUE];

export const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex <beta>', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];

// --- The stubs both sides install on the page ---

/** The page's window, whose globals are reached by name. */
type Win = Window;
const names = (win: Win): Record<string, unknown> => win as unknown as Record<string, unknown>;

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
  if (Array.isArray(value)) return value.map(v => plain(v, next));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) out[key] = plain(v, next);
  return out;
}

/**
 * What schedules.js reaches in other files, recorded instead of run: the
 * icons (PICONS), the context menu, the session launcher, the projects
 * reload and the session settings form.
 */
export function installStubs(page: Win, effects: unknown[], hold: Hold): void {
  const win = names(page);
  win.PICONS = new Proxy({}, { get: (_target, name) => (size?: number) => `<i class="picon-${String(name)}-${size}"></i>` });
  win.showContextMenu = (items: unknown[], options: unknown) => {
    hold.menu = items;
    effects.push({ showContextMenu: plain(items), options: plain(options) });
  };
  win.launchNewSession = async (target: unknown, options: unknown, behavior: unknown) => {
    effects.push({ launchNewSession: { target: plain(target), options: plain(options), behavior: plain(behavior) } });
  };
  win.loadProjects = () => { effects.push({ loadProjects: true }); };
  win.SessionConfigForm = {
    mount(container: HTMLElement, options: { runtime: string; defaults?: unknown; overrides?: Record<string, unknown>; inherit?: boolean; onChange?: (values: Record<string, unknown>) => void }) {
      const entry = { runtime: options.runtime, onChange: options.onChange || (() => {}), current: { ...(options.overrides || {}) } };
      hold.mounts.push(entry);
      effects.push({ SessionConfigForm: { runtime: options.runtime, defaults: plain(options.defaults), overrides: plain(options.overrides), inherit: options.inherit } });
      container.innerHTML = `<div class="stub-config-form" data-runtime="${options.runtime}"></div>`;
      return { getOverrides: () => ({ ...entry.current }) };
    },
  };
}

/** Make the form stub's last mount change its values, as typing in the real form does. */
export function changeForm(hold: Hold, values: Record<string, unknown>): void {
  const entry = hold.mounts[hold.mounts.length - 1];
  if (!entry) throw new Error('fixtures: no session settings form is mounted');
  entry.current = { ...values };
  entry.onChange({ ...values });
}

/** Call the item at `path` (labels, through submenus) of a menu, as a click does. */
export function pick(items: unknown[], ...path: string[]): unknown {
  let list = items as { label?: string; head?: string; onClick?: () => unknown; submenu?: unknown[] }[];
  let item: { onClick?: () => unknown; submenu?: unknown[] } | undefined;
  for (const label of path) {
    item = list.find(one => one.label === label);
    if (!item) throw new Error(`fixtures: no menu item ${label}`);
    list = (item.submenu || []) as typeof list;
  }
  return item?.onClick?.();
}

// --- Running a scenario on an env (the legacy page's, or the React twin's) ---

/** What the golden harness's env gives, as far as the driver uses it. */
export interface Env {
  window: Win;
  document: Document;
  fake: { take(): unknown[] };
  dialogs: unknown[];
  console: unknown[];
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: object): Promise<unknown>;
  tick(ms: number): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<unknown>;
  run(fn: (window: Win) => unknown): Promise<unknown>;
  html(selector: string): string;
  settle(): Promise<void>;
}

/** Plays a scenario on an env whose page functions are already installed; returns what the goldens keep. */
export async function playScenario(
  env: Env,
  scenario: Scenario,
  normalize: (element: unknown) => string,
): Promise<unknown[]> {
  const effects: unknown[] = [];
  const hold: Hold = { menu: [], mounts: [] };
  const steps: unknown[] = [];
  installStubs(env.window, effects, hold);
  steps.push({ label: 'load', calls: env.fake.take() });
  const driver: Driver = {
    async call(name, ...args) {
      const fn = names(env.window)[name];
      if (typeof fn !== 'function') throw new Error(`fixtures: the page has no ${name}`);
      return await (fn as (...a: unknown[]) => unknown)(...args);
    },
    async open(args) { await env.run(w => (names(w).showScheduleDialog as (a: unknown) => unknown)(args)); },
    click: async sel => { await env.click(sel); },
    input: async (sel, value) => { await env.input(sel, value); },
    change: async (sel, value) => { await env.change(sel, value); },
    keydown: async (sel, key, mods = {}) => { await env.keydown(sel, key, mods); },
    check: async (sel, on) => {
      await env.run(w => {
        const el = w.document.querySelector(sel) as HTMLInputElement;
        el.checked = on;
        el.dispatchEvent(new (w as unknown as { Event: typeof Event }).Event('change', { bubbles: true }));
      });
    },
    tick: async ms => { await env.tick(ms); },
    settle: () => env.settle(),
    emit: async (method, ...args) => { await env.emit(method, ...args); },
    button(html = '') {
      const button = env.document.createElement('button');
      button.innerHTML = html;
      env.document.body.appendChild(button);
      return button;
    },
    outer: element => normalize(element),
    listenWindowKeydown() {
      env.window.addEventListener('keydown', e => { effects.push({ windowKeydown: e.key }); });
    },
    menu: () => hold.menu,
    form: () => ({ change: values => changeForm(hold, values), mounts: () => hold.mounts.length }),
    snap(label) {
      const overlay = env.document.querySelector('.new-session-overlay');
      const active = env.document.activeElement as HTMLElement | null;
      steps.push({
        label,
        html: overlay ? env.html('.new-session-overlay') : null,
        calls: env.fake.take(),
        effects: effects.splice(0),
        dialogs: env.dialogs.splice(0),
        console: env.console.splice(0),
        focus: active && active !== env.document.body ? (active.id || active.className) : null,
        overlays: env.document.querySelectorAll('.new-session-overlay').length,
      });
    },
    record(label, value) { steps.push({ label, value: plain(value) }); },
  };
  await scenario.run(driver);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), effects: effects.splice(0), dialogs: env.dialogs.splice(0), console: env.console.splice(0), overlays: env.document.querySelectorAll('.new-session-overlay').length });
  return steps;
}

// --- Canned answers ---

const deferred = () => {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

interface ContextArgs { cwd?: string; projectId?: string; trackId?: string | null; cli?: string | null }

/** The answers of the dialog's api calls: a folder or a project's context, harnesses, defaults, saves. */
export function dialogResults(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    getHarnesses: () => Promise.resolve(HARNESSES),
    getScheduleContext: (place: ContextArgs) => Promise.resolve({
      target: { projectPath: place.cwd || `${HOME}/${place.projectId || 'p'}${place.trackId ? `-${place.trackId}` : ''}` },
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

const SAVE = '.new-session-start-btn';
const CANCEL = '.new-session-cancel-btn';
const DELETE = '.sd-delete-btn';

const PRESET = (every: string) => `.sd-preset[data-every="${every}"]`;

export const SCENARIOS: Record<string, () => Scenario> = {
  // --- Pure functions ---

  'load-and-lookups': () => ({
    results: { listSchedules: () => Promise.resolve([...ALL_SCHEDULES]) },
    async run(d) {
      d.record('before-load', await d.call('schedulesForFolder', SHOP));
      d.record('loaded', await d.call('loadSchedules'));
      d.record('by-id', await d.call('scheduleById', 's3'));
      d.record('by-id-missing', await d.call('scheduleById', 'nope'));
      d.record('for-folder', await d.call('schedulesForFolder', SHOP));
      d.record('for-folder-other', await d.call('schedulesForFolder', '/elsewhere'));
      d.record('for-project-cache', await d.call('schedulesForProject', { id: 'p1' }));
      d.record('for-project-node', await d.call('schedulesForProject', { id: 'p1', schedules: [FOLDER_OFF] }));
      d.record('for-project-none', await d.call('schedulesForProject', { id: 'p9' }));
      d.record('for-project-null', await d.call('schedulesForProject', null));
      d.snap('end');
    },
  }),
  'load-not-a-list': () => ({
    results: { listSchedules: () => Promise.resolve({ error: 'no' }) },
    async run(d) {
      d.record('loaded', await d.call('loadSchedules'));
      d.snap('end');
    },
  }),
  'load-fails': () => ({
    results: { listSchedules: () => Promise.reject(new Error('down')) },
    async run(d) {
      d.record('loaded', await d.call('loadSchedules'));
      d.record('by-id', await d.call('scheduleById', 's1'));
      d.snap('end');
    },
  }),
  'labels': () => ({
    async run(d) {
      const off = { ...FOLDER_DAILY, enabled: false };
      d.record('pause-off', await d.call('schedulePauseLabel', off));
      d.record('pause-off-project', await d.call('schedulePauseLabel', off, PROJECT));
      d.record('pause-none', await d.call('schedulePauseLabel', FOLDER_DAILY));
      d.record('pause-project-done', await d.call('schedulePauseLabel', PROJECT_HOURLY, PROJECT_DONE));
      d.record('pause-track-done', await d.call('schedulePauseLabel', TRACK_DONE_SCHEDULE, PROJECT));
      d.record('pause-track-active', await d.call('schedulePauseLabel', TRACK_WEEKDAYS, PROJECT));
      d.record('pause-track-unknown', await d.call('schedulePauseLabel', { ...TRACK_WEEKDAYS, trackId: 'gone' }, PROJECT));
      d.record('pause-track-no-project', await d.call('schedulePauseLabel', TRACK_DONE_SCHEDULE, null));
      for (const s of ALL_SCHEDULES) {
        d.record(`next-${s.id}`, await d.call('scheduleNextRunLabel', s));
        d.record(`next-${s.id}-in-project`, await d.call('scheduleNextRunLabel', s, PROJECT));
        d.record(`last-${s.id}`, await d.call('scheduleLastRunLabel', s));
      }
      d.record('next-project-done', await d.call('scheduleNextRunLabel', PROJECT_HOURLY, PROJECT_DONE));
      d.record('next-off', await d.call('scheduleNextRunLabel', { ...FOLDER_DAILY, enabled: false }));
      d.record('last-iso', await d.call('scheduleLastRunLabel', { lastRunAt: '2026-03-04T05:06:07.000Z' }));
      d.snap('end');
    },
  }),
  'chip-html': () => ({
    results: { listSchedules: () => Promise.resolve([FOLDER_DAILY, FOLDER_OFF]) },
    async run(d) {
      await d.call('loadSchedules');
      const session = { scheduleId: 's1', scheduledAt: '2026-01-01T09:00:00.000Z' };
      d.record('none', await d.call('scheduleChipHtml', {}));
      d.record('no-session', await d.call('scheduleChipHtml', null));
      d.record('full', await d.call('scheduleChipHtml', session));
      d.record('compact', await d.call('scheduleChipHtml', session, { compact: true }));
      d.record('unknown-schedule', await d.call('scheduleChipHtml', { scheduleId: 'gone', scheduledAt: '2026-01-01T09:05:00.000Z' }));
      d.record('no-time', await d.call('scheduleChipHtml', { scheduleId: 's2' }));
      d.record('bad-time', await d.call('scheduleChipHtml', { scheduleId: 's2', scheduledAt: 'soon' }));
      d.record('bad-time-compact', await d.call('scheduleChipHtml', { scheduleId: 's2', scheduledAt: 'soon' }, { compact: true }));
      d.record('escaped', await d.call('scheduleChipHtml', { scheduleId: 's1', scheduledAt: '2026-01-01T21:30:00.000Z' }, {}));
      d.snap('end');
    },
  }),
  'decorate-button': () => ({
    async run(d) {
      const btn = d.button('<svg></svg>');
      d.record('start', d.outer(btn));
      await d.call('decorateScheduleButton', btn, [FOLDER_DAILY, FOLDER_OFF]);
      d.record('two-one-on', d.outer(btn));
      await d.call('decorateScheduleButton', btn, [FOLDER_OFF]);
      d.record('one-all-off', d.outer(btn));
      await d.call('decorateScheduleButton', btn, [FOLDER_DAILY]);
      d.record('one-on', d.outer(btn));
      await d.call('decorateScheduleButton', btn, []);
      d.record('none-again', d.outer(btn));
      await d.call('decorateScheduleButton', btn, []);
      d.record('none-twice', d.outer(btn));
      const fresh = d.button();
      await d.call('decorateScheduleButton', fresh, [FOLDER_OFF, FOLDER_OFF, FOLDER_OFF]);
      d.record('three-all-off', d.outer(fresh));
      d.snap('end');
    },
  }),

  // --- Menus ---

  'menu-items': () => ({
    async run(d) {
      d.record('empty', await d.call('scheduleMenuItems', [], { cwd: SHOP }));
      d.record('folder', await d.call('scheduleMenuItems', [FOLDER_DAILY, FOLDER_OFF], { cwd: SHOP }));
      d.record('project', await d.call('scheduleMenuItems', [PROJECT_HOURLY, TRACK_WEEKDAYS, TRACK_DONE_SCHEDULE, NEVER_DUE], { projectId: 'p1', trackId: null }, PROJECT));
      d.record('project-done', await d.call('scheduleMenuItems', [PROJECT_HOURLY], { projectId: 'p2', trackId: null }, PROJECT_DONE));
      d.snap('end');
    },
  }),
  'folder-menu-none-opens-dialog': () => ({
    results: dialogResults(),
    async run(d) {
      await d.call('loadSchedules');
      d.snap('loaded');
      await d.call('showFolderScheduleMenu', `${HOME}/blog`, d.button());
      await d.settle();
      d.snap('dialog');
      await d.keydown('#sd-name', 'Escape');
      d.snap('closed');
    },
  }),
  'folder-menu-actions': () => ({
    results: dialogResults({ listSchedules: () => Promise.resolve([FOLDER_DAILY, FOLDER_OFF, PROJECT_HOURLY]) }),
    async run(d) {
      await d.call('loadSchedules');
      d.snap('loaded');
      const anchor = d.button();
      await d.call('showFolderScheduleMenu', SHOP, anchor);
      d.snap('menu');
      // Run now: resolves the launch and starts the session.
      d.record('run-now', pick(d.menu(), 'Morning <digest>', 'Run now'));
      await d.settle();
      d.snap('ran');
      // Turn off a schedule that is on, then turn on one that is off.
      pick(d.menu(), 'Morning <digest>', 'Turn off');
      await d.settle();
      d.snap('turned-off');
      pick(d.menu(), 'Weekly review', 'Turn on');
      await d.settle();
      d.snap('turned-on');
      // Edit opens the dialog on the schedule.
      pick(d.menu(), 'Weekly review', 'Edit…');
      await d.settle();
      d.snap('edit');
      await d.click(CANCEL);
      // New opens it for the folder.
      pick(d.menu(), 'New scheduled task…');
      await d.settle();
      d.snap('new');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'folder-menu-delete': () => ({
    results: dialogResults({ listSchedules: () => Promise.resolve([FOLDER_DAILY]) }),
    async run(d) {
      await d.call('loadSchedules');
      await d.call('showFolderScheduleMenu', SHOP, d.button());
      d.snap('menu');
      pick(d.menu(), 'Morning <digest>', 'Delete…');
      await d.settle();
      d.snap('deleted');
    },
  }),
  'project-menu-none-opens-dialog': () => ({
    results: dialogResults({ listSchedules: () => Promise.resolve([]) }),
    async run(d) {
      await d.call('loadSchedules');
      await d.call('showProjectScheduleMenu', PROJECT, d.button());
      await d.settle();
      d.snap('dialog');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'project-menu-grouped': () => ({
    results: dialogResults({ listSchedules: () => Promise.resolve([PROJECT_HOURLY, TRACK_WEEKDAYS, TRACK_DONE_SCHEDULE, FOLDER_DAILY]) }),
    async run(d) {
      await d.call('loadSchedules');
      await d.call('showProjectScheduleMenu', PROJECT, d.button());
      d.snap('menu');
      pick(d.menu(), 'New scheduled task…');
      await d.settle();
      d.snap('new');
      await d.click(CANCEL);
      pick(d.menu(), 'Track standup', 'Edit…');
      await d.settle();
      d.snap('edit');
      await d.click(CANCEL);
    },
  }),
  'project-menu-from-tree-node': () => ({
    results: dialogResults(),
    async run(d) {
      const project = { ...PROJECT, schedules: [TRACK_WEEKDAYS, PROJECT_HOURLY] };
      await d.call('showProjectScheduleMenu', project, d.button());
      d.snap('menu');
    },
  }),

  // --- Launching ---

  'launch': () => ({
    results: dialogResults({
      getEffectiveSettings: (folder: string) => Promise.resolve({ permissionMode: 'plan', chrome: true, codexSandbox: 'workspace-write', codexModel: `model-of-${folder}` }),
    }),
    async run(d) {
      const schedule = { id: 's1', prompt: 'Do it', sessionConfig: { claude: { permissionMode: null, chrome: false }, codex: { codexModel: 'custom-model' } } };
      await d.call('launchScheduledSession', null);
      await d.call('launchScheduledSession', { error: 'No folder' });
      await d.call('launchScheduledSession', { schedule });
      await d.call('launchScheduledSession', { schedule, target: { projectPath: '/first' } });
      d.snap('ignored');
      await d.call('launchScheduledSession', { schedule, target: { projectPath: '/first', projectId: 'project', trackId: 'track' }, runtime: 'claude' });
      d.snap('claude');
      await d.call('launchScheduledSession', { schedule, target: { projectPath: '/moved' }, runtime: 'codex' }, { unattended: true });
      d.snap('codex-unattended');
      await d.call('launchScheduledSession', { schedule: { id: 's2', prompt: 'Default runtime' }, target: { projectPath: '/p' } });
      d.snap('default-runtime');
    },
  }),
  'run-now': () => ({
    results: dialogResults({
      resolveScheduleLaunch: (id: string) => Promise.resolve(id === 'bad' ? { error: 'The folder is gone' } : { schedule: FOLDER_DAILY, target: { projectPath: SHOP }, runtime: 'codex' }),
    }),
    async run(d) {
      await d.call('runScheduleNow', { id: 'bad' });
      d.snap('error');
      await d.call('runScheduleNow', FOLDER_DAILY);
      d.snap('ok');
    },
  }),
  'toggle-enabled': () => ({
    results: dialogResults({
      updateSchedule: (id: string) => Promise.resolve(id === 'bad' ? { error: 'Cannot save <now>' } : { ok: true }),
    }),
    async run(d) {
      await d.call('toggleScheduleEnabled', { ...FOLDER_DAILY, id: 'bad' });
      d.snap('error');
      await d.call('toggleScheduleEnabled', FOLDER_DAILY);
      d.snap('turned-off');
      await d.call('toggleScheduleEnabled', FOLDER_OFF);
      d.snap('turned-on');
    },
  }),
  'delete-flow': () => ({
    confirm: false,
    results: dialogResults(),
    async run(d) {
      await d.call('deleteScheduleFlow', FOLDER_DAILY);
      d.snap('declined');
    },
  }),
  'delete-flow-confirmed': () => ({
    results: dialogResults({
      deleteSchedule: (id: string) => Promise.resolve(id === 'bad' ? { error: 'Locked' } : { ok: true }),
    }),
    async run(d) {
      await d.call('deleteScheduleFlow', { ...FOLDER_DAILY, id: 'bad', name: 'Bad <one>' });
      d.snap('error');
      await d.call('deleteScheduleFlow', FOLDER_DAILY);
      d.snap('deleted');
    },
  }),
  'refresh': () => ({
    results: dialogResults({ listSchedules: () => Promise.resolve([FOLDER_OFF]) }),
    async run(d) {
      await d.call('refreshSchedules');
      d.snap('refreshed');
      d.record('by-id', await d.call('scheduleById', 's2'));
    },
  }),
  'schedule-due': () => ({
    results: dialogResults({
      getEffectiveSettings: (folder: string) => (folder === '/boom' ? Promise.reject(new Error('settings down')) : Promise.resolve({ permissionMode: 'plan' })),
    }),
    async run(d) {
      d.snap('subscribed');
      await d.emit('onScheduleDue', { schedule: FOLDER_DAILY, target: { projectPath: SHOP }, runtime: 'claude' });
      d.snap('launched-unattended');
      await d.emit('onScheduleDue', { error: 'No folder' });
      d.snap('ignored');
      await d.emit('onScheduleDue', { schedule: FOLDER_DAILY, target: { projectPath: '/boom' }, runtime: 'claude' });
      d.snap('failed');
    },
  }),

  // --- The dialog ---

  'dialog-new-folder': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.tick(0);
      d.snap('focused');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'dialog-new-project-with-tracks': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ projectId: 'p1', trackId: 't3', project: PROJECT });
      await d.tick(0);
      d.snap('open');
      await d.input('#sd-name', 'Nightly <build>');
      await d.input('#sd-prompt', 'Run the "nightly" job & report');
      await d.change('#sd-track', 't1');
      d.snap('track-changed');
      await d.click(PRESET('week'));
      await d.change('#sd-weekday', '3');
      await d.input('#sd-time', '07:30');
      d.snap('weekly');
      await d.check('#sd-enabled', false);
      await d.check('#sd-catchup', true);
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-new-project-no-project-node': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ projectId: 'p7', trackId: null });
      d.snap('open');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-presets': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('default-day');
      for (const every of ['15m', '30m', 'hour', 'weekdays', 'week', 'day']) {
        await d.click(PRESET(every));
        d.snap(`preset-${every}`);
      }
      await d.click(PRESET('hour'));
      await d.input('#sd-minute', '42');
      d.snap('minute-42');
      await d.input('#sd-minute', 'abc');
      d.snap('minute-bad');
      await d.click(PRESET('day'));
      await d.input('#sd-time', '23:05');
      d.snap('time-23-05');
      await d.input('#sd-time', '');
      d.snap('time-empty');
      await d.click(PRESET('week'));
      await d.change('#sd-weekday', '0');
      d.snap('sunday');
    },
  }),
  'dialog-edit-folder-schedule': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_OFF });
      await d.tick(0);
      d.snap('open');
      await d.input('#sd-name', 'Weekly review v2');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-edit-project-schedule': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: TRACK_WEEKDAYS, project: PROJECT });
      d.snap('open');
      await d.change('#sd-track', '');
      d.snap('track-general');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-edit-on-done-track': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: TRACK_DONE_SCHEDULE, project: PROJECT });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-edit-cron-file': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: CRON_FILE });
      d.snap('open');
      await d.click(SAVE);
      d.snap('saved-keeps-cron');
      await d.open({ schedule: CRON_FILE });
      await d.click(PRESET('day'));
      d.snap('cron-replaced');
      await d.click(SAVE);
      d.snap('saved-day');
    },
  }),
  'dialog-edit-never-due': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: NEVER_DUE });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-cli-choice': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.change('#sd-cli', 'codex');
      d.snap('codex');
      await d.change('#sd-cli', '');
      d.snap('default');
      await d.change('#sd-cli', 'codex');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-harnesses-fail': () => ({
    results: dialogResults({ getHarnesses: () => Promise.reject(new Error('no registry')) }),
    async run(d) {
      await d.open({ projectId: 'p1', trackId: null, project: PROJECT });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-harnesses-null': () => ({
    results: dialogResults({ getHarnesses: () => Promise.resolve(null) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-harnesses-keep-schedule-cli': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: { ...FOLDER_DAILY, cli: 'opencode' } });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-customize': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.change('#sd-config-mode', 'custom');
      d.snap('custom');
      d.form().change({ model: 'opus', effort: 'high' });
      await d.click(SAVE);
      d.snap('saved-custom');
    },
  }),
  'dialog-customize-then-defaults': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ model: 'opus' });
      await d.change('#sd-config-mode', 'defaults');
      d.snap('back-to-defaults');
      await d.click(SAVE);
      d.snap('saved-defaults');
    },
  }),
  'dialog-customize-existing': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_OFF });
      d.snap('open');
      d.form().change({ model: 'sonnet' });
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-customize-keeps-across-cli': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ model: 'opus' });
      await d.change('#sd-cli', 'codex');
      d.snap('codex-defaults');
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ codexModel: 'gpt-demo' });
      await d.change('#sd-cli', '');
      d.snap('claude-again');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-save-error-then-ok': () => {
    let calls = 0;
    return {
      results: dialogResults({
        createSchedule: () => Promise.resolve(++calls === 1 ? { error: 'Name is required <b>' } : { id: 'new' }),
      }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(SAVE);
        d.snap('error');
        await d.input('#sd-name', 'Fixed');
        await d.keydown('#sd-name', 'Enter', { metaKey: true });
        d.snap('saved');
      },
    };
  },
  'dialog-update-error': () => ({
    results: dialogResults({ updateSchedule: () => Promise.resolve({ error: 'Gone' }) }),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      await d.click(SAVE);
      d.snap('error');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'dialog-context-error': () => ({
    results: dialogResults({ getScheduleContext: () => Promise.resolve({ error: 'No such folder <x>' }) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.click(SAVE);
      d.snap('save-stays-disabled');
      await d.keydown('#sd-name', 'Enter', { ctrlKey: true });
      d.snap('shortcut-does-nothing');
      await d.keydown('#sd-name', 'Escape');
      d.snap('closed');
    },
  }),
  'dialog-defaults-fail': () => ({
    results: dialogResults({ getEffectiveSettings: () => Promise.reject(new Error('settings down')) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
    },
  }),
  'dialog-context-without-runtime': () => ({
    results: dialogResults({ getScheduleContext: () => Promise.resolve({ target: { projectPath: SHOP } }) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('runtime-defaults-to-claude');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-delete-confirmed': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      d.snap('open');
      await d.click(DELETE);
      d.snap('deleted');
    },
  }),
  'dialog-delete-declined': () => ({
    confirm: false,
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      await d.click(DELETE);
      d.snap('declined-dialog-already-closed');
    },
  }),
  'dialog-escape-and-shortcuts': () => ({
    results: dialogResults(),
    async run(d) {
      d.listenWindowKeydown();
      await d.open({ cwd: SHOP });
      await d.keydown('#sd-name', 'Enter');
      d.snap('plain-enter-does-nothing');
      await d.keydown('#sd-name', 'a');
      d.snap('other-key');
      await d.keydown('#sd-name', 'Escape');
      d.snap('escaped');
      await d.keydown('body', 'Escape');
      d.snap('escape-without-dialog-reaches-window');
      await d.open({ cwd: SHOP });
      await d.input('#sd-name', 'By ctrl');
      await d.keydown('#sd-prompt', 'Enter', { ctrlKey: true });
      d.snap('ctrl-enter-saved');
      await d.open({ cwd: SHOP });
      await d.keydown('#sd-prompt', 'Enter', { metaKey: true });
      d.snap('meta-enter-saved');
    },
  }),
  'dialog-two-dialogs': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.open({ schedule: FOLDER_DAILY });
      d.snap('both-open');
      await d.keydown('#sd-name', 'Escape');
      d.snap('after-escape');
    },
  }),
  'dialog-slow-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        d.snap('loading');
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('loaded');
      },
    };
  },
  'dialog-save-waits-for-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.keydown('#sd-name', 'Enter', { metaKey: true });
        d.snap('shortcut-while-loading');
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('saved-once-loaded');
      },
    };
  },
  'dialog-closed-before-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(CANCEL);
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('closed-and-quiet');
      },
    };
  },
  'dialog-stale-configuration': () => {
    const first = deferred();
    const second = deferred();
    let calls = 0;
    return {
      results: dialogResults({ getScheduleContext: () => (++calls === 1 ? first.promise : second.promise) }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.change('#sd-cli', 'codex');
        d.snap('second-request');
        second.resolve({ target: { projectPath: '/second' }, runtime: 'codex' });
        await d.settle();
        d.snap('second-loaded');
        first.resolve({ target: { projectPath: '/first' }, runtime: 'claude' });
        await d.settle();
        d.snap('first-ignored');
      },
    };
  },
  'dialog-closed-before-harnesses': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getHarnesses: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(CANCEL);
        gate.resolve(HARNESSES);
        await d.settle();
        d.snap('quiet');
      },
    };
  },
};
