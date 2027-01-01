// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list, the calendar and the editor of scheduled tasks on screen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/schedules/index';
import { isRecord } from '../../../src/ui/record';
import { unsavedOf } from '../../../src/ui/unsaved';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { PROJECT, TREE } from '../fixtures';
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
  await screen.press('r', 'return', 'down');
  await screen.press('r');
  assert.equal(notice(screen), 'Started “Morning triage”');
  await screen.press('p');
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete “Morning triage”?');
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
  await screen.press('down', 'e');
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
  assert.match(await screen.frame(), /New schedule · harbor/);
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
  assert.match(await screen.frame(), /Edit schedule · harbor/);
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
  assert.match(await outside.frame(), /In \/srv/);
  assert.match(await outside.frame(), /No folder here/);
  await outside.press('ctrl+s');
  assert.equal(link.callsOf('create-schedule').length, 0);
  await outside.destroy();
  const gone = await renderView(editOutside, { focusOn: { id: 'nope' } }, fake());
  assert.match(await gone.frame(), /This scheduled task is gone\./);
  await gone.destroy();
  const bare = await renderView(editOutside, {}, fake(), { width: 120, height: 60 });
  assert.match(await bare.frame(), /New schedule · In/);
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
