// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the scheduled tasks (legacy/schedules.js) are captured and
// compared with: made-up demo data and the steps to drive its functions and
// its dialog, written once against an abstract Driver. The legacy capture
// (schedules.capture.test.ts) runs them on schedules.js and writes the
// goldens; the React twin (src/renderer/views/schedules/schedules.golden.test.tsx)
// runs the same steps and must match them.
/// <reference lib="dom" />

import type { Win, Hold, Scenario, Driver } from './schedules-page';
import { plain, ALL_SCHEDULES, SHOP, FOLDER_OFF, FOLDER_DAILY, PROJECT, PROJECT_HOURLY, PROJECT_DONE, TRACK_DONE_SCHEDULE, TRACK_WEEKDAYS, NEVER_DUE, dialogResults, HOME, CANCEL } from './schedules-page';
import { pageFunction, callPage, element } from '../read';
import { setInnerHtml } from '../../test-dom';
import { pick } from './menu-pick';
import { DIALOG_SCENARIOS } from './schedules-dialog.fixtures';
export { NOW, plain } from './schedules-page';

export { pick } from './menu-pick';

/**
 * What schedules.js reaches in other files, recorded instead of run: the
 * icons (PICONS), the context menu, the session launcher, the projects
 * reload and the session settings form.
 */
export function installStubs(page: Win, effects: unknown[], hold: Hold): void {
  Object.assign(page, {
    PICONS: new Proxy({}, { get: (_target, name) => (size?: number) => `<i class="picon-${String(name)}-${size}"></i>` }),
    showContextMenu: (items: unknown[], options: unknown) => {
      hold.menu = items;
      effects.push({ showContextMenu: plain(items), options: plain(options) });
    },
    launchNewSession: (target: unknown, options: unknown, behavior: unknown) => {
      effects.push({ launchNewSession: { target: plain(target), options: plain(options), behavior: plain(behavior) } });
      return Promise.resolve();
    },
    loadProjects: () => {
      effects.push({ loadProjects: true });
    },
  });
  Object.assign(page, {
    SessionConfigForm: {
      mount(container: HTMLElement, options: { runtime: string; defaults?: unknown; overrides?: Record<string, unknown>; inherit?: boolean; onChange?: (values: Record<string, unknown>) => void }) {
        const entry = { runtime: options.runtime, onChange: options.onChange || (() => {}), current: { ...(options.overrides || {}) } };
        hold.mounts.push(entry);
        effects.push({ SessionConfigForm: { runtime: options.runtime, defaults: plain(options.defaults), overrides: plain(options.overrides), inherit: options.inherit } });
        setInnerHtml(container, `<div class="stub-config-form" data-runtime="${options.runtime}"></div>`);
        return { getOverrides: () => ({ ...entry.current }) };
      },
    },
  });
}

/** Make the form stub's last mount change its values, as typing in the real form does. */
export function changeForm(hold: Hold, values: Record<string, unknown>): void {
  const entry = hold.mounts[hold.mounts.length - 1];
  if (!entry) throw new Error('fixtures: no session settings form is mounted');
  entry.current = { ...values };
  entry.onChange({ ...values });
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
export async function playScenario(env: Env, scenario: Scenario, normalize: (element: unknown) => string): Promise<unknown[]> {
  const effects: unknown[] = [];
  const hold: Hold = { menu: [], mounts: [] };
  const steps: unknown[] = [];
  installStubs(env.window, effects, hold);
  steps.push({ label: 'load', calls: env.fake.take() });
  const driver: Driver = {
    async call(name, ...args) {
      return await pageFunction(env.window, name)(...args);
    },
    async open(args) {
      await env.run((w) => callPage(w, 'showScheduleDialog', args));
    },
    click: async (sel) => {
      await env.click(sel);
    },
    input: async (sel, value) => {
      await env.input(sel, value);
    },
    change: async (sel, value) => {
      await env.change(sel, value);
    },
    keydown: async (sel, key, mods = {}) => {
      await env.keydown(sel, key, mods);
    },
    check: async (sel, on) => {
      await env.run((w) => {
        const el = element(w.document.querySelector(sel));
        Reflect.set(el, 'checked', on);
        el.dispatchEvent(new w.Event('change', { bubbles: true }));
      });
    },
    tick: async (ms) => {
      await env.tick(ms);
    },
    settle: () => env.settle(),
    emit: async (method, ...args) => {
      await env.emit(method, ...args);
    },
    button(html = '') {
      const button = env.document.createElement('button');
      setInnerHtml(button, html);
      env.document.body.appendChild(button);
      return button;
    },
    outer: (element) => normalize(element),
    listenWindowKeydown() {
      env.window.addEventListener('keydown', (e) => {
        effects.push({ windowKeydown: e.key });
      });
    },
    menu: () => hold.menu,
    form: () => ({ change: (values) => changeForm(hold, values), mounts: () => hold.mounts.length }),
    snap(label) {
      const overlay = env.document.querySelector('.new-session-overlay');
      const active = env.document.activeElement;
      steps.push({
        label,
        html: overlay ? env.html('.new-session-overlay') : null,
        calls: env.fake.take(),
        effects: effects.splice(0),
        dialogs: env.dialogs.splice(0),
        console: env.console.splice(0),
        focus: active && active !== env.document.body ? active.id || active.className : null,
        overlays: env.document.querySelectorAll('.new-session-overlay').length,
      });
    },
    record(label, value) {
      steps.push({ label, value: plain(value) });
    },
  };
  await scenario.run(driver);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), effects: effects.splice(0), dialogs: env.dialogs.splice(0), console: env.console.splice(0), overlays: env.document.querySelectorAll('.new-session-overlay').length });
  return steps;
}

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
  labels: () => ({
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

  launch: () => ({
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
  refresh: () => ({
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
  ...DIALOG_SCENARIOS,
};
