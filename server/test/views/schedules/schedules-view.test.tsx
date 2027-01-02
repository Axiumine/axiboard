// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list, the calendar and the editor of scheduled tasks on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/schedules/index';
import { VIEWS as SETTINGS } from '../../../src/views/settings/index';
import { isRecord } from '../../../src/ui/record';
import { unsavedOf } from '../../../src/ui/unsaved';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { PROJECT, TREE } from '../fixtures';
import { infoWith } from '../settings/fixtures';
import { SCHEDULE } from './fixtures';

const paused = { ...SCHEDULE, id: 's2', name: 'Nightly', enabled: false };
const run = { scheduleId: 's1', name: 'Morning triage', at: Date.UTC(2026, 11, 2, 9), allDay: false, state: 'planned', text: '' };
const day = (n: number, more: object = {}) => ({ key: `d${n}`, start: Date.UTC(2026, 11, n), day: n, inMonth: true, today: false, runs: [], ...more });
const month = {
  days: [day(1, { inMonth: false }), day(2, { today: true, runs: [run] }), day(3, { runs: [run, { ...run, at: run.at + 1 }] }), day(4), day(5), day(6), day(7), day(8), day(9)],
  skipped: 1,
};
const fake = (more: object = {}) =>
  createFakeLink({
    'get-project-tree': TREE,
    'list-schedules': [SCHEDULE, paused],
    'run-schedule': null,
    'update-schedule': null,
    'delete-schedule': null,
    'get-schedule-calendar': month,
    'get-harnesses': [
      { id: 'claude', label: 'Claude', enabled: true },
      { id: 'codex', label: 'Codex', enabled: false },
    ],
    'get-schedule-context': { target: { projectPath: PROJECT.root }, runtime: 'claude' },
    'get-effective-settings': {},
    'get-claude-accounts': { accounts: [] },
    'create-schedule': null,
    'test-schedule-check': { starts: true, lines: ['would start'] },
    ...more,
  });

const project = viewOf(VIEWS, 'schedules.project');
const all = viewOf(VIEWS, 'schedules.all');
const edit = viewOf(VIEWS, 'schedules.edit-project');
const editOutside = viewOf(VIEWS, 'schedules.edit');

test('the keys of a task run, pause, delete and edit it', async () => {
  const link = fake();
  const screen = await renderView(project, { projectId: 'p1' }, link, { width: 120 });
  // The cursor starts on the first task, past its project's name.
  await screen.press('r');
  assert.equal(notice(screen), 'Started “Morning triage”');
  await screen.press('p');
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete the scheduled task “Morning triage”?');
  await answer(screen, true);
  await screen.press('e');
  assert.deepEqual(screen.place(), { viewId: 'schedules.edit-project', target: { projectId: 'p1', focusOn: { id: 's1' } } });
  await screen.press('return');
  await answer(screen, 'run');
  await screen.press('return');
  await answer(screen, 'edit');
  await screen.press('return');
  await answer(screen, null);
  await screen.press('down', 'p', 'n', 'shift+r');
  assert.deepEqual(screen.place().target, { projectId: 'p1' });
  assert.equal(link.callsOf('delete-schedule').length, 1);
  assert.deepEqual(link.callsOf('update-schedule').at(-1), ['s2', { enabled: true }]);
  await screen.destroy();
});

test('all the tasks: a new one asks where', async () => {
  const screen = await renderView(all, {}, fake(), { width: 120 });
  await screen.press('e');
  assert.deepEqual(screen.place(), { viewId: 'schedules.edit', target: { focusOn: { id: 's1' } } });
  await screen.press('n');
  await answer(screen, null);
  await screen.press('n');
  await answer(screen, 'p1');
  assert.deepEqual(screen.place().target, { projectId: 'p1' });
  await screen.destroy();
});

test('the calendar shows the runs of a day and opens their task', async () => {
  const link = fake();
  const screen = await renderView(all, {}, link, { width: 120, height: 40 });
  await screen.press('c');
  assert.match(await screen.frame(), /1 task is off or paused/);
  await screen.press('return');
  assert.deepEqual(screen.place().target, { focusOn: { id: 's1' } });
  await screen.press('right', 'return');
  assert.equal(titleOfDialog(screen), 'Runs of the day');
  await answer(screen, null);
  await screen.click('3 •2');
  await screen.press('return');
  assert.equal(titleOfDialog(screen), 'Runs of the day');
  await answer(screen, null);
  await screen.press('return');
  await answer(screen, `gone\n${run.at}`);
  await screen.press('right', 'return', 'left', 'down', 'up', '[', ']', 'c');
  assert.match(await screen.frame(), /Nightly/);
  await screen.destroy();
});

test('an empty month has nothing to open; a computer without a calendar offers none', async () => {
  const empty = await renderView(project, { projectId: 'p1' }, fake({ 'get-schedule-calendar': { days: [], skipped: 0 } }), { width: 120 });
  await empty.press('c', 'right', 'return');
  assert.match(await empty.frame(), /Nothing planned/);
  await empty.destroy();
  const older = await renderView(all, {}, createFakeLink({ 'get-project-tree': TREE, 'list-schedules': [] }, { missing: ['get-schedule-calendar'] }), { width: 120 });
  await older.press('c', 'r');
  assert.match(await older.frame(), /No scheduled tasks\./);
  await older.destroy();
});

test('a new task is written, filled from a template, and saved', async () => {
  const link = fake();
  const screen = await renderView(edit, { projectId: 'p1' }, link, { width: 120, height: 60 });
  assert.match(await screen.frame(), /New scheduled task — harbor/);
  await screen.run(() => screen.hosts.navigation.navigation.open('schedules.project', {}));
  await screen.press('ctrl+p');
  await answer(screen, null);
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  assert.match(await screen.frame(), /Review pull requests/);
  await screen.press('ctrl+t');
  assert.match(await screen.frame(), /would start/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the scheduled task you are writing']);
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('create-schedule').length, 1);
  assert.equal(screen.place().viewId, 'schedules.edit-project');
  await screen.destroy();
});

test('a task due once catches up unless the user says otherwise', async () => {
  const link = fake();
  const screen = await renderView(edit, { projectId: 'p1' }, link, { width: 120, height: 60 });
  await screen.press('ctrl+p');
  await answer(screen, 'triage');
  // From Weekdays to Once.
  await screen.press('tab', 'tab', 'right', 'right');
  await screen.press('ctrl+s');
  const [sent] = link.callsOf('create-schedule')[0] ?? [];
  assert.deepEqual(isRecord(sent) && [sent.every, sent.catchUp], ['once', true]);
  await screen.destroy();
});

test('a timing changed in the form is sent; escape leaves it', async () => {
  const link = fake({ 'list-schedules': [{ ...SCHEDULE, condition: { commits: false, checks: false, pulls: false, command: 'date' } }] });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 120, height: 60 });
  assert.match(await screen.frame(), /Edit scheduled task — harbor/);
  await screen.press('ctrl+t');
  await answer(screen, false);
  await screen.press('tab', 'tab', 'right');
  await screen.press('ctrl+s', 'escape');
  const [id, fields] = link.callsOf('update-schedule')[0] ?? [];
  assert.equal(id, 's1');
  assert.equal(isRecord(fields) && fields.every, 'weekdays');
  await screen.destroy();
});

test('a task for a folder outside a project, one that is gone, and settings that cannot be read', async () => {
  const link = fake({ 'get-schedule-context': { error: 'No folder here' } });
  const outside = await renderView(editOutside, { focusOn: { cwd: '/srv' } }, link, { width: 120, height: 60 });
  assert.match(await outside.frame(), /New scheduled task — srv/);
  assert.match(await outside.frame(), /No folder here/);
  await outside.press('ctrl+s');
  assert.equal(link.callsOf('create-schedule').length, 0);
  await outside.destroy();
  const gone = await renderView(editOutside, { focusOn: { id: 'nope' } }, fake());
  assert.match(await gone.frame(), /This scheduled task is gone\./);
  await gone.destroy();
  const bare = await renderView(editOutside, {}, fake(), { width: 120, height: 60 });
  assert.match(await bare.frame(), /New scheduled task —/);
  await bare.destroy();
});

test('the editor of a one-time task that ran says so, and when', async () => {
  const ran = { ...SCHEDULE, every: 'once' as const, runAt: new Date(2020, 0, 1, 9, 0).toISOString(), lastRunAt: new Date(2020, 0, 1, 9, 1).toISOString() };
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, fake({ 'list-schedules': [ran] }), { width: 120, height: 60 });
  assert.match(await screen.frame(), /Done: this one-time task ran on 2020-01-01 09:01\./);
  await screen.destroy();
});

test('the editor says that the CLI of a task cannot start', async () => {
  const link = fake({ 'list-schedules': [{ ...SCHEDULE, cli: 'claude' }], 'check-installation-part': { id: 'claude', label: 'Claude Code', state: 'fix', text: 'Not found.' } });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 120, height: 60 });
  assert.match(await screen.frame(), /Claude Code: Not found\./);
  await screen.destroy();
});

const flat = async (screen: Awaited<ReturnType<typeof renderView>>): Promise<string> => (await screen.frame()).replace(/\s+/g, ' ');

/** Tab until the keyboard is on the field. */
async function goTo(screen: Awaited<ReturnType<typeof renderView>>, label: string): Promise<void> {
  for (let step = 0; step < 30 && !(await screen.frame()).includes(`› ${label}`); step += 1) await screen.press('tab');
}

const TRACKED = { projects: [{ ...PROJECT, tracks: [{ id: 't1', name: 'Docs', status: 'active', cwd: null, cli: null, sessions: [] }] }] };

const write = (link: ReturnType<typeof fake>) => renderView(edit, { projectId: 'p1' }, link, { width: 160, height: 80 });

test('a template says what it asks, and drops a condition that cannot be checked where the task runs', async () => {
  const link = fake({ 'get-project-tree': TRACKED, 'test-schedule-check': { lines: ['could not check the pull requests'] } });
  const screen = await write(link);
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  const dropped = await flat(screen);
  assert.match(dropped, /It asks the agent to change nothing/);
  assert.match(dropped, /GitHub or GitLab cannot be checked here, so the template adds no condition\./);
  assert.match(dropped, /‹ Daily ›.*‹ Every time ›/);
  await goTo(screen, 'Prompt');
  await screen.type('x');
  assert.match(await flat(screen), /The prompt is not the template’s as written/);
  // Another track may be another folder: it is checked there.
  link.answer('test-schedule-check', { starts: true, lines: ['would start'] });
  await goTo(screen, 'Track');
  await screen.press('right');
  assert.equal(link.callsOf('test-schedule-check').length, 2);
  assert.ok(JSON.stringify(link.callsOf('test-schedule-check').at(-1)).includes('"trackId":"t1"'));
  await screen.press('ctrl+p');
  await answer(screen, '');
  assert.doesNotMatch(await flat(screen), /It asks the agent|The prompt is not/);
  await goTo(screen, 'Track');
  await screen.press('left');
  assert.equal(link.callsOf('test-schedule-check').length, 2);
  await screen.destroy();
});

test('a check that fails, or one that a newer choice replaced, fills nothing of its own', async () => {
  const held: ((value: unknown) => void)[] = [];
  const link = fake({ 'test-schedule-check': () => new Promise((resolve) => held.push(resolve)) });
  const screen = await write(link);
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  assert.match(await flat(screen), /Checking what can be watched here…/);
  await screen.press('ctrl+p');
  await answer(screen, 'triage');
  await screen.run(() => held.shift()?.({ error: 'no' }));
  assert.match(await flat(screen), /Morning triage.*‹ Weekdays ›/);
  link.answer('test-schedule-check', () => Promise.reject(new Error('lost')));
  await screen.press('ctrl+p');
  await answer(screen, 'checks');
  assert.match(await flat(screen), /the template adds no condition/);
  await screen.destroy();
});

test('the answer of a test check goes once what it tested changes', async () => {
  const screen = await write(fake());
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  await screen.press('ctrl+t');
  assert.match(await flat(screen), /would start/);
  await goTo(screen, 'Failed checks');
  await screen.press('space');
  assert.doesNotMatch(await flat(screen), /would start/);
  await screen.destroy();
});

test('with conditions off none is offered, a task that has one says it does not start, and saving keeps it', async () => {
  const task = { ...SCHEDULE, condition: { commits: true, checks: false, pulls: false, command: null } };
  const link = fake({ 'list-schedules': [task], 'get-global-settings': { values: { scheduleConditions: false } } });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 160, height: 80 });
  const frame = await flat(screen);
  assert.match(frame, /Conditions are off in Settings › Features, so this task does not start\./);
  assert.doesNotMatch(frame, /Only when something changed/);
  await screen.press('ctrl+s');
  const [, patch] = link.callsOf('update-schedule')[0] ?? [];
  assert.ok(isRecord(patch) && !('condition' in patch));
  await screen.destroy();
  const fresh = await write(fake({ 'get-global-settings': { values: { scheduleConditions: false } } }));
  await fresh.press('ctrl+p');
  await answer(fresh, 'review');
  assert.match(await flat(fresh), /Conditions are off in Settings › Features, so the template adds no condition\./);
  await fresh.destroy();
  const plain = await write(fake({ 'get-global-settings': { values: { scheduleTemplates: false } } }));
  assert.ok(!plain.hints().some((hint) => hint.keys === 'ctrl+p'));
  await plain.destroy();
});

test('the editor says that a task would start in Bypass, and that others can write what it starts from', async () => {
  const task = { ...SCHEDULE, condition: { commits: false, checks: false, pulls: true, command: null } };
  const link = fake({ 'list-schedules': [task], 'get-effective-settings': { permissionMode: 'bypassPermissions' }, 'test-schedule-check': { starts: true, lines: [] } });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 160, height: 80 });
  assert.match(await flat(screen), /Claude starts in Bypass[^:]*: it runs everything without asking\. Others can write what this task starts from, and nothing checks what it does\./);
  await screen.destroy();
});

test('a task says when it ran and runs next, and is deleted from its editor after a yes', async () => {
  const link = fake({ 'list-schedules': [{ ...SCHEDULE, lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString() }] });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 160, height: 60 });
  assert.match(await flat(screen), /Last run: \d+m ago · Next run: /);
  await screen.press('ctrl+x');
  await answer(screen, false);
  assert.equal(link.callsOf('delete-schedule').length, 0);
  link.answer('delete-schedule', { error: 'locked' });
  await screen.press('ctrl+x');
  await answer(screen, true);
  assert.equal(notice(screen), 'locked');
  link.answer('delete-schedule', null);
  await screen.press('ctrl+x');
  await answer(screen, true);
  assert.equal(link.callsOf('delete-schedule').length, 2);
  await screen.destroy();
});

test('s says the starts that were skipped, and the calendar goes back to today', async () => {
  const link = fake({ 'list-schedules': [{ ...SCHEDULE, skips: [{ at: '2020-01-01T10:00:00Z', text: 'nothing new', times: 2 }] }] });
  const screen = await renderView(project, { projectId: 'p1' }, link, { width: 120, height: 40 });
  await screen.press('down', 's');
  assert.equal(titleOfDialog(screen), '“Morning triage” did not start');
  await answer(screen, true);
  await screen.press('return');
  await answer(screen, 'skips');
  await answer(screen, true);
  await screen.press('c', '[', 't');
  assert.equal(link.callsOf('get-schedule-calendar').length, 3);
  await screen.destroy();
});

test('a task is not saved while its template is being tried, nor made twice by a second ctrl+s', async () => {
  const checks: ((value: unknown) => void)[] = [];
  const saves: ((value: unknown) => void)[] = [];
  const link = fake({ 'test-schedule-check': () => new Promise((resolve) => checks.push(resolve)), 'create-schedule': () => new Promise((resolve) => saves.push(resolve)) });
  const screen = await write(link);
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Checking what can be watched here: save once it is done.');
  assert.equal(link.callsOf('create-schedule').length, 0);
  await screen.run(() => checks.shift()?.({ starts: true, lines: ['would start'] }));
  await screen.press('ctrl+s', 'ctrl+s');
  assert.equal(link.callsOf('create-schedule').length, 1);
  await screen.run(() => saves.shift()?.(null));
  await screen.destroy();
});

test('while the fields say no timing, the next run is still the one of the task', async () => {
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, fake(), { width: 160, height: 80 });
  await goTo(screen, 'Time');
  await screen.type('x');
  assert.match(await flat(screen), /9:30x/);
  assert.match(await flat(screen), /Next run: (today|tomorrow|in )/);
  await screen.destroy();
});

test('a field written and emptied again takes the template, and the form shows it', async () => {
  const screen = await write(fake());
  await goTo(screen, 'Name');
  await screen.type('x');
  await screen.press('backspace', 'ctrl+p');
  await answer(screen, 'triage');
  assert.match(await flat(screen), /Morning triage/);
  await screen.destroy();
});

test('a template for a folder outside a project is checked in that folder', async () => {
  const link = fake();
  const screen = await renderView(editOutside, { focusOn: { cwd: '/srv' } }, link, { width: 160, height: 80 });
  await screen.press('ctrl+p');
  await answer(screen, 'review');
  const [asked] = link.callsOf('test-schedule-check')[0] ?? [];
  assert.deepEqual(isRecord(asked) && [asked.cwd, asked.projectId], ['/srv', undefined]);
  await screen.destroy();
});

test('a task read from a schedule file says that the file is its source', async () => {
  const link = fake({ 'list-schedules': [{ ...SCHEDULE, sourceFile: '/work/schedules/triage.md' }] });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { id: 's1' } }, link, { width: 160, height: 80 });
  await goTo(screen, 'Prompt');
  assert.match(await flat(screen), /The file stays the source of truth/);
  await screen.destroy();
});

test('Templates turned off in Settings › Features leaves a new task with none to start from', async () => {
  let info = infoWith();
  const link = fake({
    'get-global-settings': () => info,
    'set-global-settings': (patch: Record<string, unknown>) => {
      info = infoWith({ ...info.values, ...patch });
      return { ok: true, settings: info.values };
    },
    'get-codex-models': [],
    'get-app-version': '1.0.0',
    'updater-state': { mode: 'off', phase: 'idle' },
  });
  const offered = async (): Promise<boolean> => {
    const editor = await write(link);
    const found = editor.hints().some((hint) => hint.keys === 'ctrl+p');
    await editor.destroy();
    return found;
  };
  assert.equal(await offered(), true);
  const settings = await renderView(viewOf(SETTINGS, 'settings.settings'), { focusOn: { tab: 'features', row: 'scheduleTemplates' } }, link, { width: 120, height: 45 });
  await settings.press('return');
  await settings.destroy();
  assert.equal(await offered(), false);
});
