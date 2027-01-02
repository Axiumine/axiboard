// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The schedules model: the cache, the labels, the launch of a due schedule, the menus and the chip. Its neighbours (the
// dialog, the context menu, the shell's launch and project loader, the native question) are stand-ins.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { must } from '../../../../testing/must';

interface CalendarCall {
  title: string;
  schedules: Schedule[];
  skipped: number;
  onOpen(schedule: Schedule): void;
}

const stubs = vi.hoisted(() => ({
  showScheduleDialog: vi.fn<(options: unknown) => void>(),
  showScheduleCalendar: vi.fn<(call: CalendarCall) => void>(),
  showContextMenu: vi.fn<(items: ScheduleMenuItem[], position: { anchor: Element }) => void>(),
  launchNewSession: vi.fn<(target: unknown, options: Record<string, unknown>, behaviour: unknown) => Promise<unknown>>(),
  loadProjects: vi.fn<() => void>(),
  alertOnTarget: vi.fn<(message: string) => void>(),
  confirmOnTarget: vi.fn<(message: string) => boolean>(),
}));

vi.mock('./ScheduleDialog', () => ({ showScheduleDialog: stubs.showScheduleDialog }));
vi.mock('./ScheduleCalendar', () => ({ showScheduleCalendar: stubs.showScheduleCalendar }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: stubs.showContextMenu }));
vi.mock('../../app/shell/open-session', () => ({ launchNewSession: stubs.launchNewSession }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: stubs.loadProjects }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: stubs.alertOnTarget, confirmOnTarget: stubs.confirmOnTarget }));

import * as menus from './schedule-menus';
import * as model from './schedules-model';
import type { Schedule, ScheduleLaunch, ScheduleMenuItem } from './schedules-model';

type Fn = Mock<(...args: unknown[]) => unknown>;
type Api = Record<'listSchedules' | 'getEffectiveSettings' | 'resolveScheduleLaunch' | 'updateSchedule' | 'deleteSchedule', Fn> & { onScheduleDue: Mock<(listener: (launch: unknown) => void) => void> };
/** The window.api of the test's page. */
let page: Api;

const A: Schedule = { id: 'a', name: 'Alpha', enabled: true, every: '15m', projectId: 'p', trackId: null };
const B: Schedule = { id: 'b', name: 'Beta', enabled: false, every: '15m', projectId: 'p', trackId: 't1' };
const C: Schedule = { id: 'c', name: 'Gamma', enabled: true, every: '15m', cwd: '/work/dir' };

function useApi(extra: Partial<Api> = {}): Api {
  const api = {
    listSchedules: vi.fn().mockResolvedValue([A, B, C]),
    getEffectiveSettings: vi.fn().mockResolvedValue({ model: 'x' }),
    resolveScheduleLaunch: vi.fn(),
    updateSchedule: vi.fn().mockResolvedValue({}),
    deleteSchedule: vi.fn().mockResolvedValue({}),
    onScheduleDue: vi.fn(),
    ...extra,
  };
  page = api;
  Object.assign(window, { api });
  return api;
}

beforeEach(async () => {
  for (const stub of Object.values(stubs)) stub.mockReset();
  stubs.launchNewSession.mockResolvedValue(undefined);
  stubs.confirmOnTarget.mockReturnValue(true);
  useApi({ listSchedules: vi.fn().mockResolvedValue([]) });
  await model.loadSchedules();
  useApi();
});

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
  vi.restoreAllMocks();
});

test('loadSchedules caches the list; a failure or a non-list empties the cache', async () => {
  expect(await model.loadSchedules()).toEqual([A, B, C]);
  expect(model.scheduleById('b')).toEqual(B);
  expect(model.scheduleById('zzz')).toBeNull();
  expect(model.scheduleById(null)).toBeNull();

  useApi({ listSchedules: vi.fn().mockResolvedValue({ not: 'a list' }) });
  expect(await model.loadSchedules()).toEqual([]);

  useApi({ listSchedules: vi.fn().mockRejectedValue(new Error('down')) });
  expect(await model.loadSchedules()).toEqual([]);
});

test("folder and project schedules come from the cache, a project node's own list first", async () => {
  await model.loadSchedules();
  expect(model.schedulesForFolder('/work/dir')).toEqual([C]);
  expect(model.schedulesForFolder('/other')).toEqual([]);
  expect(model.schedulesForProject({ id: 'p' })).toEqual([A, B]);
  expect(model.schedulesForProject(null)).toEqual([C]);
  const own = [{ id: 'z', name: 'Zeta' }];
  expect(model.schedulesForProject({ id: 'p', schedules: own })).toBe(own);
});

test('why a schedule is not firing', () => {
  expect(model.schedulePauseLabel({ ...A, enabled: false })).toBe('off');
  expect(model.schedulePauseLabel(A, { status: 'done' })).toBe('paused: project done');
  const project = { id: 'p', tracks: [{ id: 't1', status: 'done' }, { id: 't2' }] };
  expect(model.schedulePauseLabel({ ...A, trackId: 't1' }, project)).toBe('paused: track done');
  expect(model.schedulePauseLabel({ ...A, trackId: 't2' }, project)).toBe('');
  expect(model.schedulePauseLabel({ ...A, trackId: 't1' }, { id: 'p' })).toBe('');
  expect(model.schedulePauseLabel({ ...A, trackId: 't1' })).toBe('');
  expect(model.schedulePauseLabel(A)).toBe('');
});

test('the next run: the pause reason, "never" for a schedule that cannot come due, else the description', () => {
  expect(model.scheduleNextRunLabel({ ...A, enabled: false })).toBe('off');
  expect(model.scheduleNextRunLabel({ id: 'x', name: 'X', enabled: true, every: 'nonsense' })).toBe('never');
  expect(model.scheduleNextRunLabel(A)).toMatch(/\S/);
  expect(model.scheduleNextRunLabel(A)).not.toBe('never');
});

test('the last run: never, a bad date, or the formatted date', () => {
  expect(model.scheduleLastRunLabel(A)).toBe('never');
  expect(model.scheduleLastRunLabel({ ...A, lastRunAt: 'not a date' })).toBe('never');
  expect(model.scheduleLastRunLabel({ ...A, lastRunAt: '2026-01-05T09:30:00Z' })).not.toBe('never');
});

test('launching ignores a launch main could not resolve', async () => {
  for (const launch of [null, undefined, { error: 'x' }, {}, { schedule: A }] as (ScheduleLaunch | null | undefined)[]) {
    await model.launchScheduledSession(launch);
  }
  expect(stubs.launchNewSession).not.toHaveBeenCalled();
});

test('a due schedule starts an ordinary session of its runtime with its prompt, without taking focus', async () => {
  const launch: ScheduleLaunch = { schedule: { ...A, prompt: 'do it' }, target: { projectPath: '/p' } };
  await model.launchScheduledSession(launch);
  const [target, options, behaviour] = must(stubs.launchNewSession.mock.calls[0]);
  expect(target).toBe(launch.target);
  expect(options).toMatchObject({ runtime: 'claude', initialPrompt: 'do it', scheduleId: 'a' });
  expect(options.unattended).toBeUndefined();
  expect(behaviour).toEqual({ focus: false });
  expect(page.getEffectiveSettings).toHaveBeenCalledWith('/p');
});

test('an unattended launch says so, and a schedule can name its runtime and its own configuration', async () => {
  const launch: ScheduleLaunch = { schedule: { ...A, prompt: 'p', sessionConfig: { codex: { codexModel: 'm' } } }, target: { projectPath: '/p' }, runtime: 'codex' };
  await model.launchScheduledSession(launch, { unattended: true });
  const options = must(stubs.launchNewSession.mock.calls[0])[1];
  expect(options).toMatchObject({ runtime: 'codex', unattended: true, codexModel: 'm' });
});

test('a due schedule with the defaults of its folder starts in the mode that holds there then; one of its own goes over it', async () => {
  const startsIn = async (mode: string, sessionConfig?: Schedule['sessionConfig']): Promise<unknown> => {
    page.getEffectiveSettings.mockResolvedValue({ permissionMode: mode });
    await model.launchScheduledSession({ schedule: { ...A, prompt: 'p', ...(sessionConfig && { sessionConfig }) }, target: { projectPath: '/p' } }, { unattended: true });
    return must(stubs.launchNewSession.mock.calls.at(-1))[1].permissionMode;
  };
  expect(await startsIn('auto')).toBe('auto');
  expect(await startsIn('bypassPermissions')).toBe('bypassPermissions');
  expect(await startsIn('bypassPermissions', { claude: { permissionMode: 'plan' } })).toBe('plan');
});

test('run now: a launch error is shown, else the schedule starts', async () => {
  const api = useApi();
  api.resolveScheduleLaunch.mockResolvedValueOnce({ error: 'no folder' });
  await model.runScheduleNow(A);
  expect(stubs.alertOnTarget).toHaveBeenCalledWith('no folder');
  expect(stubs.launchNewSession).not.toHaveBeenCalled();

  api.resolveScheduleLaunch.mockResolvedValueOnce({ schedule: A, target: { projectPath: '/p' } });
  await model.runScheduleNow(A);
  expect(api.resolveScheduleLaunch).toHaveBeenLastCalledWith('a');
  expect(stubs.launchNewSession).toHaveBeenCalledTimes(1);
});

test('turning a schedule on or off reloads on success and shows the error otherwise', async () => {
  const api = useApi();
  await model.toggleScheduleEnabled(A);
  expect(api.updateSchedule).toHaveBeenCalledWith('a', { enabled: false });
  expect(api.listSchedules).toHaveBeenCalledTimes(1);
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);

  api.updateSchedule.mockResolvedValueOnce({ error: 'bad' });
  await model.toggleScheduleEnabled(B);
  expect(stubs.alertOnTarget).toHaveBeenCalledWith('bad');
  expect(api.updateSchedule).toHaveBeenLastCalledWith('b', { enabled: true });
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

test('deleting asks first, then reloads, or shows the error', async () => {
  const api = useApi();
  stubs.confirmOnTarget.mockReturnValueOnce(false);
  await model.deleteScheduleFlow(A);
  expect(stubs.confirmOnTarget.mock.calls[0]?.[0]).toContain('Delete the scheduled task “Alpha”?');
  expect(api.deleteSchedule).not.toHaveBeenCalled();

  await model.deleteScheduleFlow(A);
  expect(api.deleteSchedule).toHaveBeenCalledWith('a');
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);

  api.deleteSchedule.mockResolvedValueOnce({ error: 'locked' });
  await model.deleteScheduleFlow(A);
  expect(stubs.alertOnTarget).toHaveBeenCalledWith('locked');
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

function rowsOf(items: ScheduleMenuItem[]): string[] {
  return items.map((item) => item.head ?? (item.sep ? '---' : (item.label ?? '')));
}

test('the menu rows of a list: one row per schedule with its submenu, then a row to add one', () => {
  const items = menus.scheduleMenuItems([A, { ...B, enabled: false }], { projectId: 'p', trackId: null }, { id: 'p' });
  expect(rowsOf(items)).toEqual(['Scheduled tasks', 'Alpha', 'Beta', '---', 'New scheduled task…']);
  expect(items[1]).toMatchObject({ muted: false });
  expect(items[2]).toMatchObject({ muted: true, hint: 'off' });
  const sub = items[1]?.submenu ?? [];
  expect(rowsOf(sub)).toEqual(['every 15 minutes', 'Edit…', 'Run now', 'Turn off', '---', 'Delete…']);
  expect(items[2]?.submenu?.[3]?.label).toBe('Turn on');
});

test('each submenu row does its job', async () => {
  const api = useApi();
  api.resolveScheduleLaunch.mockResolvedValue({ error: 'e' });
  const project = { id: 'p' };
  const items = menus.scheduleMenuItems([A], { projectId: 'p', trackId: 'tt' }, project);
  const sub = items[1]?.submenu ?? [];
  sub[1]?.onClick?.();
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ schedule: A, project });
  await sub[2]?.onClick?.();
  expect(api.resolveScheduleLaunch).toHaveBeenCalledWith('a');
  await sub[3]?.onClick?.();
  expect(api.updateSchedule).toHaveBeenCalledWith('a', { enabled: false });
  await sub[5]?.onClick?.();
  expect(api.deleteSchedule).toHaveBeenCalledWith('a');
  items.at(-1)?.onClick?.();
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ projectId: 'p', trackId: 'tt', project });
});

test('a menu without schedules is the add row alone', () => {
  expect(rowsOf(menus.scheduleMenuItems([], { cwd: '/w' }))).toEqual(['New scheduled task…']);
});

test('the Sessions-tab clock opens the dialog when the folder has no schedule, else the menu', async () => {
  const anchor = document.createElement('button');
  menus.showFolderScheduleMenu('/work/dir', anchor);
  expect(stubs.showScheduleDialog).toHaveBeenCalledWith({ cwd: '/work/dir' });
  expect(stubs.showContextMenu).not.toHaveBeenCalled();

  await model.loadSchedules();
  menus.showFolderScheduleMenu('/work/dir', anchor);
  const [items, options] = must(stubs.showContextMenu.mock.calls[0]);
  expect(rowsOf(items)).toEqual(['Scheduled tasks', 'Gamma', '---', 'New scheduled task…', 'Calendar…']);
  expect(options.anchor).toBe(anchor);
});

test('the project button opens the dialog when the project has none, else rows grouped by track', async () => {
  const anchor = document.createElement('button');
  const empty = { id: 'q' };
  menus.showProjectScheduleMenu(empty, anchor);
  expect(stubs.showScheduleDialog).toHaveBeenCalledWith({ projectId: 'q', trackId: null, project: empty });

  await model.loadSchedules();
  const project = {
    id: 'p',
    tracks: [
      { id: 't1', name: 'Track one' },
      { id: 't2', name: 'Track two' },
    ],
  };
  menus.showProjectScheduleMenu(project, anchor);
  const [items] = must(stubs.showContextMenu.mock.calls[0]);
  expect(rowsOf(items)).toEqual(['General', 'Alpha', 'Track one', 'Beta', '---', 'New scheduled task…', 'Calendar…']);
  items.at(-2)?.onClick?.();
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ projectId: 'p', trackId: null, project });
});

const calendarCall = (index: number): CalendarCall => must(stubs.showScheduleCalendar.mock.calls[index])[0];

test('the Calendar row opens the calendar with the schedules that are on, and how many are not shown', async () => {
  await model.loadSchedules();
  const anchor = document.createElement('button');
  menus.showFolderScheduleMenu('/work/dir', anchor);
  const [folderItems] = must(stubs.showContextMenu.mock.calls[0]);
  folderItems.at(-1)?.onClick?.();
  expect(stubs.showScheduleCalendar).toHaveBeenLastCalledWith(expect.objectContaining({ schedules: [C], skipped: 0 }));
  expect(calendarCall(0).title).toBe('work/dir');

  const project = { id: 'p', name: 'Demo', status: 'done' };
  menus.showProjectScheduleMenu(project, anchor);
  must(stubs.showContextMenu.mock.calls[1])[0].at(-1)?.onClick?.();
  expect(stubs.showScheduleCalendar).toHaveBeenLastCalledWith(expect.objectContaining({ schedules: [], skipped: 2, title: 'Demo' }));
  calendarCall(1).onOpen(A);
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ schedule: A, project });

  menus.showProjectScheduleMenu({ id: 'p' }, anchor);
  must(stubs.showContextMenu.mock.calls[2])[0].at(-1)?.onClick?.();
  expect(calendarCall(2).title).toBe('this project');
});

test('a project without tracks lists its schedules under General', async () => {
  await model.loadSchedules();
  menus.showProjectScheduleMenu({ id: 'p' }, document.createElement('button'));
  const [items] = must(stubs.showContextMenu.mock.calls[0]);
  expect(rowsOf(items)).toEqual(['General', 'Alpha', '---', 'New scheduled task…', 'Calendar…']);
});

test('a project with no id and a track with no name: the menu adds to no project, the heading is empty', () => {
  const anchor = document.createElement('button');
  const empty = {};
  menus.showProjectScheduleMenu(empty, anchor);
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ projectId: null, trackId: null, project: empty });

  const project = { schedules: [B], tracks: [{ id: 't1' }] };
  menus.showProjectScheduleMenu(project, anchor);
  const [items] = must(stubs.showContextMenu.mock.calls[0]);
  expect(rowsOf(items)).toEqual(['', 'Beta', '---', 'New scheduled task…', 'Calendar…']);
  items.at(-2)?.onClick?.();
  expect(stubs.showScheduleDialog).toHaveBeenLastCalledWith({ projectId: null, trackId: null, project });
});

test('the clock button is tinted and badged by how many schedules it has', () => {
  const btn = document.createElement('button');
  model.decorateScheduleButton(btn, []);
  expect(btn.title).toBe('New scheduled task');
  expect(btn.classList.contains('has-schedules')).toBe(false);

  model.decorateScheduleButton(btn, [A]);
  expect(btn.title).toBe('1 scheduled task');
  expect(btn.querySelector('.schedule-count')?.textContent).toBe('1');
  expect(btn.classList.contains('all-off')).toBe(false);

  model.decorateScheduleButton(btn, [{ ...A, enabled: false }, { ...B }]);
  expect(btn.title).toBe('2 scheduled tasks');
  expect(btn.querySelectorAll('.schedule-count')).toHaveLength(1);
  expect(btn.querySelector('.schedule-count')?.textContent).toBe('2');
  expect(btn.classList.contains('all-off')).toBe(true);

  model.decorateScheduleButton(btn, []);
  expect(btn.querySelector('.schedule-count')).toBeNull();
  expect(btn.title).toBe('New scheduled task');
});

test('the chip of a scheduled session: empty without a schedule id, the name and the time, or the clock alone', async () => {
  expect(model.scheduleChipHtml(null)).toBe('');
  expect(model.scheduleChipHtml({})).toBe('');
  await model.loadSchedules();

  const full = model.scheduleChipHtml({ scheduleId: 'a', scheduledAt: '2026-01-05T09:30:00Z' });
  expect(full).toContain('pane-tag--schedule');
  expect(full).toContain('Alpha');
  expect(full).toContain(' · ');
  expect(full).toContain('Started by the scheduled task “Alpha” at ');

  const unknown = model.scheduleChipHtml({ scheduleId: 'gone' });
  expect(unknown).toContain('Scheduled');
  expect(unknown).not.toContain(' · ');
  expect(unknown).toContain('Started by the scheduled task “Scheduled”"');

  const compact = model.scheduleChipHtml({ scheduleId: 'a', scheduledAt: '2026-01-05T09:30:00Z' }, { compact: true });
  expect(compact).toContain('pane-tag--icon');
  expect(compact).not.toContain('Alpha</span>');
});

test('a name with quotes stays in the tooltip of the chip, and makes no attribute of its own', async () => {
  const name = `Tidy" data-planted="1" 'up' <b>`;
  useApi({ listSchedules: vi.fn().mockResolvedValue([{ ...A, name }]) });
  await model.loadSchedules();
  for (const compact of [false, true]) {
    const host = new DOMParser().parseFromString(model.scheduleChipHtml({ scheduleId: 'a' }, { compact }), 'text/html').body;
    const chip = host.firstElementChild;
    expect(chip?.getAttributeNames()).toEqual(['class', 'title']);
    expect(chip?.getAttribute('title')).toBe(`Started by the scheduled task “${name}”`);
    expect(host.querySelector('b')).toBeNull();
  }
});

test("main's schedule-due starts the session, unattended; a failure is logged", async () => {
  const api = useApi();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  model.subscribeScheduleDue();
  const [listener] = must(api.onScheduleDue.mock.calls[0]);
  listener({ schedule: A, target: { projectPath: '/p' } });
  await vi.waitFor(() => expect(stubs.launchNewSession).toHaveBeenCalledTimes(1));
  expect(must(stubs.launchNewSession.mock.calls[0])[1].unattended).toBe(true);

  stubs.launchNewSession.mockRejectedValueOnce(new Error('boom'));
  listener({ schedule: A, target: { projectPath: '/p' } });
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith('[schedule] launch failed', expect.any(Error)));
});

test('a page without the due event subscribes to nothing', () => {
  const api = useApi();
  Reflect.deleteProperty(api, 'onScheduleDue');
  expect(() => model.subscribeScheduleDue()).not.toThrow();
  Reflect.deleteProperty(window, 'api');
  expect(() => model.subscribeScheduleDue()).not.toThrow();
});

test("the default launch goes through the shell's launchNewSession", async () => {
  const target = { projectPath: '/p' };
  await model.scheduleCalls.launchNewSession(target, { a: 1 }, { focus: false });
  expect(stubs.launchNewSession).toHaveBeenCalledWith(target, { a: 1 }, { focus: false });
});

test('a one-shot with no next run is done when it ran and missed when it did not; the rest never run', () => {
  expect(model.noNextRunLabel({ every: 'once', lastRunAt: '2026-01-01T00:00:00.000Z' })).toBe('done');
  expect(model.noNextRunLabel({ every: 'once', lastRunAt: null })).toBe('missed');
  expect(model.noNextRunLabel({ every: 'day', lastRunAt: '2026-01-01T00:00:00.000Z' })).toBe('never');
  expect(model.noNextRunLabel({})).toBe('never');
  const past = new Date(Date.now() - 86400000).toISOString();
  expect(model.scheduleNextRunLabel({ id: 'o', name: 'O', enabled: true, every: 'once', runAt: past, lastRunAt: past })).toBe('done');
  expect(model.scheduleNextRunLabel({ id: 'o', name: 'O', enabled: true, every: 'once', runAt: past })).toBe('missed');
  const later = new Date(Date.now() + 5 * 86400000).toISOString();
  expect(model.scheduleNextRunLabel({ id: 'o', name: 'O', enabled: true, every: 'once', runAt: later })).toMatch(/\S/);
});

test('the menu shows the last check, but not while its condition is switched off: then it only says it is paused', () => {
  const at = new Date();
  const lastCheck = { at: at.toISOString(), text: 'nothing new' };
  const rowOf = (conditionsOff: boolean) => menus.scheduleMenuItems([{ ...A, conditionsOff, lastCheck }], { projectId: 'p' }, { id: 'p' })[1];
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const head = { head: `Last check ${time}: nothing new` };
  expect(must(rowOf(false)).submenu?.[1]).toEqual(head);
  expect(rowOf(true)).toMatchObject({ muted: true, hint: 'paused: conditions are off' });
  expect(must(rowOf(true)).submenu).not.toContainEqual(head);
});

test('a check of another day says which', () => {
  const lastCheck = { at: '2026-01-05T12:00:00.000Z', text: 'started: new commits' };
  const [, row] = menus.scheduleMenuItems([{ ...A, lastCheck }], { projectId: 'p' }, { id: 'p' });
  expect(must(must(row).submenu?.[1]).head).toMatch(/^Last check Jan 5, .*: started: new commits$/);
});

test('the list is read again when Conditions is switched, and only then', async () => {
  const listeners: ((change: { changed?: string[] }) => void)[] = [];
  const api = useApi();
  Object.assign(api, {
    onGlobalSettingsChanged: (listener: (change: { changed?: string[] }) => void) => {
      listeners.push(listener);
    },
  });
  model.followConditionsSwitch();
  const [listener] = listeners;
  must(listener)({ changed: ['appTheme'] });
  must(listener)({});
  expect(api.listSchedules).not.toHaveBeenCalled();
  must(listener)({ changed: ['scheduleConditions'] });
  await vi.waitFor(() => expect(stubs.loadProjects).toHaveBeenCalledTimes(1));
  expect(api.listSchedules).toHaveBeenCalledTimes(1);

  Reflect.deleteProperty(window, 'api');
  expect(() => model.followConditionsSwitch()).not.toThrow();
});

test('the menu lists the skipped starts of a task that has some', () => {
  const day = '2026-01-05T12:00:00.000Z';
  const skips = [
    { at: day, text: 'nothing new', times: 3 },
    { at: day, text: 'the last run has not finished', times: 1 },
  ];
  const [, row] = menus.scheduleMenuItems([{ ...A, skips }], { projectId: 'p' }, { id: 'p' });
  const item = must(row).submenu?.find((entry) => entry.label === 'Skipped starts…');
  must(item).onClick?.();
  expect(stubs.alertOnTarget).toHaveBeenCalledWith(expect.stringMatching(/did not start:\n\nJan 5, .*: nothing new \(3 checks in a row\)\nJan 5, .*: the last run has not finished$/));
});
