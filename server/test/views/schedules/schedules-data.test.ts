// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of scheduled tasks, the calendar and the values of the form.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import { WAITS_FOR_YES } from '@axiboard/shared/schedule-bypass';
import { TEMPLATES } from '@axiboard/shared/schedule-templates';
import { chosenDay, dayNames, dayText, monthTitle, moveDay, runText, skippedText, stepMonth, weeksOf } from '../../../src/views/schedules/calendar-data';
import { conditionFields, conditionOf, initialCondition, NOTHING_TICKED } from '../../../src/views/schedules/condition';
import { draftFields, initialValues, scheduleInput, templateValues } from '../../../src/views/schedules/draft';
import { placeChoices } from '../../../src/views/schedules/editor-data';
import { saveSchedule, testCheck } from '../../../src/views/schedules/save-schedule';
import { chooseAction, doAction, onceNote, onceOutcome, pickPlace, readSchedules, scheduleItems, scheduleRow } from '../../../src/views/schedules/schedules-data';
import { configsOf, readSession, sessionFields } from '../../../src/views/schedules/session-settings';
import { isRecord } from '../../../src/ui/record';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs, PROJECT, TREE } from '../fixtures';
import { SCHEDULE } from './fixtures';

const other = (more: Partial<Schedule>): Schedule => ({ ...SCHEDULE, ...more });

test('tasks stand by project, and those of none by folder', async () => {
  const link = createFakeLink({
    'list-schedules': [SCHEDULE, other({ id: 's2', projectId: null, cwd: '/x/y/tools', enabled: false, lastCheck: { at: 'x', text: 'nothing new' } }), other({ id: 's3', projectId: 'gone' }), other({ id: 's4', projectId: null, cwd: null }), null],
    'get-project-tree': TREE,
  });
  const data = await readSchedules(link);
  assert.equal(data.schedules.length, 4);
  const rows = scheduleItems(data).map(scheduleRow);
  assert.deepEqual(
    rows.map((row) => row.title),
    ['harbor', 'Morning triage', 'y/tools', 'Morning triage', 'Project', 'Morning triage', '', 'Morning triage'],
  );
  assert.deepEqual(rows[3], { title: 'Morning triage', detail: 'Every day at 09:30 (paused) · nothing new', indent: 2, mark: '○', tone: 'muted' });
  assert.equal(scheduleItems(data, 'p1').length, 2);
  link.answer('list-schedules', null);
  assert.deepEqual((await readSchedules(link)).schedules, []);
  link.answer('list-schedules', { error: 'The database is closed' });
  await assert.rejects(readSchedules(link), /database is closed/);
});

test('a one-time task whose time is over says whether it ran', () => {
  const runAt = new Date(2026, 11, 30, 8, 53).toISOString();
  const once = other({ every: 'once', atHour: null, atMinute: null, runAt });
  const at = Date.parse(runAt);
  // Still to run, and in its own minute, when it may not have started yet.
  assert.equal(onceOutcome(once, at - 60_000), null);
  assert.equal(onceOutcome(once, at + 30_000), null);
  assert.equal(onceOutcome(once, at + 60_000), 'missed');
  assert.equal(onceOutcome(other({ every: 'once', runAt: null }), at), null);
  assert.equal(onceOutcome(SCHEDULE, at), null);

  const done = { ...once, lastRunAt: new Date(2026, 11, 30, 8, 54).toISOString() };
  const row = (schedule: Schedule) => scheduleRow({ key: schedule.id, schedule });
  assert.deepEqual(row(done), { title: 'Morning triage', detail: 'Once on 2026-12-30 08:53 · done', indent: 2, mark: '✓', tone: 'muted' });
  assert.equal(onceNote(done), 'Done: this one-time task ran on 2026-12-30 08:54.');

  // The time of this test is after that of the task.
  const gone = { ...once, runAt: new Date(2020, 0, 1, 9, 0).toISOString() };
  assert.deepEqual(row(gone), { title: 'Morning triage', detail: 'Once on 2020-01-01 09:00 · missed', indent: 2, mark: '○', tone: 'muted' });
  assert.equal(onceNote(gone), 'Missed: the time of this one-time task went by and it did not run.');

  const planned = { ...once, runAt: new Date(2100, 0, 1, 9, 0).toISOString() };
  assert.equal(row(planned).mark, '●');
  assert.equal(onceNote(planned), null);
  assert.equal(row({ ...planned, enabled: false }).mark, '○');
});

test('what the sheet of a task offers', async () => {
  for (const choice of ['run', 'edit', 'pause', 'delete']) assert.equal(await chooseAction(fakeDialogs(choice), SCHEDULE), choice);
  assert.equal(await chooseAction(fakeDialogs(null), other({ enabled: false })), null);
});

test('run, pause, delete with a question, and what fails is said', async () => {
  const link = createFakeLink({ 'run-schedule': null, 'update-schedule': null, 'delete-schedule': { error: 'locked' } });
  const dialogs = fakeDialogs(false, true);
  const host = { link, dialogs };
  assert.equal(await doAction(host, 'run', SCHEDULE), true);
  assert.equal(await doAction(host, 'pause', SCHEDULE), true);
  assert.equal(await doAction(host, 'delete', SCHEDULE), false);
  assert.equal(await doAction(host, 'delete', SCHEDULE), true);
  assert.deepEqual(link.callsOf('update-schedule'), [['s1', { enabled: false }]]);
  assert.deepEqual(
    dialogs.notices.map((one) => one.text),
    ['Started “Morning triage”', 'locked'],
  );
});

test('a task held for Bypass says so, and starts by itself once the user has read why and allowed it', async () => {
  const condition = { commits: false, checks: false, pulls: false, command: 'tickets check' };
  const held = other({ condition, skips: [{ at: '2026-12-01T09:00:00.000Z', text: WAITS_FOR_YES, times: 2 }] });
  const detail = (schedule: Schedule) => scheduleRow({ key: 's', schedule }).detail;
  assert.match(String(detail(held)), /waits for your yes to Bypass$/);
  for (const free of [{ ...held, bypassAllowed: true }, { ...held, skips: [{ at: '', text: 'nothing new', times: 1 }] }, SCHEDULE]) assert.doesNotMatch(String(detail(free)), /Bypass/);
  assert.equal(await chooseAction(fakeDialogs('allow'), held), 'allow');

  const link = createFakeLink({}, { computer: { 'allow-schedule-bypass': { ok: true } } });
  const dialogs = fakeDialogs(false, true, true);
  assert.equal(await doAction({ link, dialogs }, 'allow', held), false);
  assert.equal(await doAction({ link, dialogs }, 'allow', held), true);
  assert.equal(await doAction({ link, dialogs }, 'allow', { ...held, condition: { ...condition, command: null, pulls: true } }), true);
  assert.deepEqual(link.callsOf('allow-schedule-bypass'), [
    ['s1', condition, true],
    ['s1', { ...condition, command: null, pulls: true }, true],
  ]);
});

test('a task of no project asks where it goes', async () => {
  const projects: Project[] = [PROJECT, { ...PROJECT, id: 'p2', status: 'done' }];
  const dialogs = fakeDialogs(null, 'p1', '', ' /srv ', '', ' ', '', null);
  assert.equal(await pickPlace(dialogs, projects), null);
  assert.deepEqual(await pickPlace(dialogs, projects), { projectId: 'p1' });
  assert.deepEqual(await pickPlace(dialogs, projects), { focusOn: { cwd: '/srv' } });
  assert.equal(await pickPlace(dialogs, projects), null);
  assert.equal(await pickPlace(dialogs, projects), null);
});

const day = (n: number, more: object = {}) => ({ key: `d${n}`, start: Date.UTC(2026, 11, n), day: n, inMonth: true, today: false, runs: [], ...more });

test('the arithmetic of the calendar', () => {
  const days = [day(1, { inMonth: false }), day(2), day(3, { today: true }), day(4), day(5), day(6), day(7), day(8)];
  assert.deepEqual(stepMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.equal(monthTitle({ year: 2026, month: 11 }), 'December 2026');
  assert.equal(weeksOf(days).length, 2);
  assert.equal(dayNames(days)[0], 'Tue');
  assert.equal(dayText(day(5)), '5');
  assert.equal(dayText(day(5, { runs: [{}] })), '5 •1');
  assert.equal(chosenDay(days, 'd4')?.day, 4);
  assert.equal(chosenDay(days, null)?.day, 3);
  assert.equal(chosenDay([day(1, { inMonth: false }), day(2)], null)?.day, 2);
  assert.equal(moveDay(days, 'd4', 7), 'd8');
  assert.equal(moveDay(days, 'd1', -1), 'd1');
  assert.equal(moveDay([], 'x', 1), 'x');
  const run = { scheduleId: 's', name: 'n', at: Date.UTC(2026, 0, 1, 9, 5), allDay: false, state: 'planned' as const, text: 'Every 15 minutes' };
  assert.equal(runText(run), '9:05 AM · n · planned');
  assert.equal(runText({ ...run, allDay: true }), 'Every 15 minutes · n · planned');
  assert.equal(skippedText(0), '');
  assert.equal(skippedText(1), '1 task is off or paused, and not shown.');
  assert.equal(skippedText(2), '2 tasks are off or paused, and not shown.');
});

const context = { existing: undefined, canTest: true, places: [], clis: [], session: [] };
const ids = (values: Parameters<typeof draftFields>[0], more: object = {}) => draftFields(values, { ...context, ...more }).map((field) => field.id);

test('the form of a new task, and the fields each timing takes', () => {
  const values = initialValues(undefined);
  assert.equal(values.every, 'day');
  assert.equal(values.time, '9:00');
  assert.equal(values.enabled, true);
  assert.deepEqual(ids(values), ['name', 'prompt', 'every', 'time', 'conditional', 'cli', 'catchUp', 'enabled']);
  assert.ok(ids({ ...values, every: 'week' }).includes('weekday'));
  assert.ok(ids({ ...values, every: 'weekdays' }).includes('time'));
  assert.ok(ids({ ...values, every: 'hour' }).includes('minute'));
  assert.ok(!ids({ ...values, every: '15m' }).includes('time'));
  const once = ids({ ...values, every: 'once' });
  assert.ok(once.includes('date') && !once.includes('conditional'));
  assert.ok(!ids(values, { canTest: false }).includes('conditional'));
  assert.ok(ids(values, { places: [{ id: '', title: 'p' }] }).includes('trackId'));
});

test('a task that is there fills the form; its cron stays until another timing is picked', () => {
  const existing = other({ every: 'cron', cron: '0 * * * *', trackId: 't1', cli: 'codex', atHour: null, atMinute: null, weekday: 3, catchUp: 1 });
  const values = initialValues(existing);
  assert.equal(values.trackId, 't1');
  assert.equal(values.catchUp, true);
  const runs = draftFields(values, { ...context, existing }).find((field) => field.id === 'every');
  assert.match(runs?.help ?? '', /^Cron 0 \* \* \* \*, set on the computer/);
  const input = scheduleInput(existing, values, true);
  assert.equal(input.fields?.every, undefined);
  assert.equal(input.fields?.cli, 'codex');
  assert.equal(scheduleInput(existing, { ...values, every: 'day', time: '8:15' }, true).fields?.atHour, 8);
});

test('a template fills the form; without conditions it runs once a day', () => {
  const [triage, review] = TEMPLATES;
  assert.ok(triage && review);
  const values = initialValues(undefined);
  assert.equal(templateValues(values, triage, true).conditional, 'always');
  const watched = templateValues(values, review, true);
  assert.deepEqual([watched.every, watched.conditional, watched.pulls, watched.command], ['hour', 'changed', true, '']);
  assert.equal(templateValues(values, review, false).every, 'day');
});

test('what a repeating task waits for', () => {
  assert.equal(initialCondition(undefined).conditional, 'always');
  const saved = initialCondition({ commits: false, checks: true, pulls: false, command: 'date' });
  assert.deepEqual([saved.conditional, saved.command], ['changed', 'date']);
  assert.equal(conditionFields(initialCondition(undefined), false).length, 1);
  assert.match(conditionFields(saved, true)[0]?.help ?? '', /Conditions are off/);
  assert.deepEqual(conditionOf({ conditional: 'always' }), { condition: null });
  assert.deepEqual(conditionOf({ conditional: 'changed' }), { error: NOTHING_TICKED });
  assert.deepEqual(conditionOf({ conditional: 'changed', command: ' date ' }).condition, { commits: false, checks: false, pulls: false, command: 'date' });
  assert.equal(conditionOf({ conditional: 'changed', checks: true }).condition?.command, null);
});

const filled = { ...initialValues(undefined), name: 'n', prompt: 'p' };
const saving = { existing: undefined, values: filled, timingChanged: true, canTest: true, configs: {}, place: { projectId: 'p1' } };

test('a task is created where it was asked for, and changed where it is', async () => {
  const link = createFakeLink({ 'create-schedule': null, 'update-schedule': null });
  const host = { link, dialogs: fakeDialogs() };
  assert.equal(await saveSchedule(host, saving), true);
  assert.equal(await saveSchedule(host, { ...saving, place: { cwd: '/srv' }, canTest: false }), true);
  assert.equal(await saveSchedule(host, { ...saving, place: {}, values: { ...filled, every: 'once', date: '2026-12-24 09:30' } }), true);
  assert.equal(await saveSchedule(host, { ...saving, existing: SCHEDULE }), true);
  const [first, outside, once] = link.callsOf('create-schedule').map(([input]) => (isRecord(input) ? input : {}));
  assert.deepEqual([first?.projectId, first?.trackId, first?.condition], ['p1', null, null]);
  assert.ok(outside && !('trackId' in outside) && !('condition' in outside));
  assert.equal(outside.cwd, '/srv');
  assert.equal(once?.cwd, null);
  assert.equal(link.callsOf('update-schedule')[0]?.[0], 's1');
});

test('a form that is wrong is not sent, and a new command is read first', async () => {
  const link = createFakeLink({ 'create-schedule': { error: 'No such folder' } });
  const dialogs = fakeDialogs(false, true);
  const host = { link, dialogs };
  assert.equal(await saveSchedule(host, { ...saving, values: { ...filled, name: '' } }), false);
  assert.equal(await saveSchedule(host, { ...saving, values: { ...filled, conditional: 'changed', commits: false } }), false);
  const command = { ...saving, values: { ...filled, conditional: 'changed', command: 'date' } };
  assert.equal(await saveSchedule(host, command), false);
  assert.equal(await saveSchedule(host, command), false);
  assert.deepEqual(
    dialogs.notices.map((one) => one.text),
    ['A schedule needs a name and a prompt', NOTHING_TICKED, 'No such folder'],
  );
  assert.equal(link.callsOf('create-schedule').length, 1);
});

test('Test check says what the computer would find', async () => {
  const link = createFakeLink({ 'test-schedule-check': { starts: true, lines: ['one', 'two'] } });
  const host = { link, dialogs: fakeDialogs(false, true) };
  assert.equal(await testCheck(host, { conditional: 'always' }, {}), NOTHING_TICKED);
  assert.equal(await testCheck(host, { conditional: 'changed', command: 'date' }, {}), null);
  assert.equal(await testCheck(host, { conditional: 'changed', command: 'date' }, { cli: null }), 'one\ntwo');
  link.answer('test-schedule-check', {});
  assert.equal(await testCheck(host, { conditional: 'changed', commits: true }, {}), '');
  link.answer('test-schedule-check', { error: 'no forge' });
  assert.equal(await testCheck(host, { conditional: 'changed', commits: true }, {}), 'no forge');
  link.answer('test-schedule-check', () => Promise.reject(new Error('lost')));
  assert.equal(await testCheck(host, { conditional: 'changed', commits: true }, {}), 'lost');
});

const sessionLink = () =>
  createFakeLink({
    'get-schedule-context': { target: { projectPath: '/w' }, runtime: 'claude' },
    'get-effective-settings': {},
    'get-claude-accounts': { accounts: [] },
  });

test('the session settings are those of where the task would run', async () => {
  const link = sessionLink();
  assert.deepEqual(await readSession(link, {}), { runtime: 'claude', projectPath: '/w', defaults: {}, accounts: [] });
  link.answer('get-effective-settings', { error: 'Not a folder of a project' });
  await assert.rejects(readSession(link, {}), /Not a folder of a project/);
  link.answer('get-effective-settings', null);
  link.answer('get-schedule-context', { target: { projectPath: '/w' } });
  link.answer('get-claude-accounts', () => Promise.reject(new Error('none')));
  assert.deepEqual(await readSession(link, {}), { runtime: 'claude', projectPath: '/w', defaults: {}, accounts: [] });
  link.answer('get-schedule-context', { error: 'No folder' });
  await assert.rejects(readSession(link, {}), /No folder/);
  link.answer('get-schedule-context', null);
  await assert.rejects(readSession(link, {}), /cannot be read/);
});

test('only what differs from the folder is saved with the task', async () => {
  const session = await readSession(sessionLink(), {});
  assert.deepEqual(sessionFields(undefined, {}, {}), []);
  assert.deepEqual(
    sessionFields(session, {}, {}).map((field) => field.id),
    ['custom'],
  );
  const fields = sessionFields(session, {}, { custom: true });
  assert.ok(fields.length > 1);
  const option = fields.find((field) => field.kind === 'switch' && field.id !== 'custom');
  assert.ok(option);
  const key = option.id.replace('option:claude:', '');
  const kept = { claude: { unknown: 'x' }, codex: { a: 1 } };
  assert.deepEqual(configsOf(undefined, kept, {}), kept);
  assert.deepEqual(configsOf(session, kept, { custom: false }), { codex: { a: 1 } });
  assert.deepEqual(configsOf(session, {}, {}), {});
  assert.deepEqual(configsOf(session, {}, { custom: true }), { claude: {} });
  const changed = configsOf(session, kept, { [option.id]: option.value !== true });
  assert.equal(changed.claude?.unknown, 'x');
  assert.equal(changed.claude[key], option.value !== true);
  const back = configsOf(session, changed, { [option.id]: option.value });
  assert.ok(!(key in (back.claude ?? {})));
});

test('the places of a task: the project folder and its open tracks', () => {
  const track = { cwd: null, cli: null, sessions: [] };
  const project: Project = {
    ...PROJECT,
    tracks: [
      { ...track, id: 't1', name: 'Docs', status: 'active' },
      { ...track, id: 't2', name: 'Old', status: 'done' },
    ],
  };
  const data = { existing: undefined, project, cwd: undefined, harnesses: [] };
  assert.deepEqual(
    placeChoices(data).map((choice) => choice.title),
    ['harbor', 'Docs'],
  );
  assert.equal(placeChoices({ ...data, existing: other({ trackId: 't2' }) }).length, 3);
  assert.deepEqual(placeChoices({ ...data, project: PROJECT }), []);
  assert.deepEqual(placeChoices({ ...data, project: undefined }), []);
});
