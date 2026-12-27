// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schedule_task: a session that starts once, later. Each check an agent meets, and what is handed to the schedules.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createScheduleTask, MAX_AHEAD_MS, MAX_WAITING } = require(srcPaths.file('src/main/manage/schedule-task.ts'));

const DAY = 24 * 60 * 60 * 1000;
const when = (ms = 2 * DAY) => new Date(Date.now() + ms).toISOString();

class Refused extends Error {}

/** The task's maker over a fake app; `state` is what the checks read, `made` what the schedules got. */
function setup(over = {}) {
  const state = {
    session: { id: 'lead', projectPath: '/work/app', runtime: 'codex' },
    folders: { '/work/app': { agentSessions: true } },
    cliOff: new Set(),
    schedules: [],
    place: { project: { id: 'p1', name: 'App' }, trackId: 't1', folder: '/work/app' },
    createResult: null,
    ...over,
  };
  const made = [];
  const destinations = [];
  const scheduleTask = createScheduleTask({
    projects: {
      listSchedules: () => state.schedules,
      createSchedule: (spec) => {
        made.push(spec);
        return state.createResult || { ok: true, schedule: { id: 'task-1', runAt: spec.runAt } };
      },
    },
    refuse: (message) => {
      throw new Refused(message);
    },
    runningSession: () => state.session,
    settingsFor: (folder) => state.folders[folder] || { agentSessions: true },
    isCliEnabled: (cli) => !state.cliOff.has(cli),
    destination: (...args) => {
      destinations.push(args);
      return state.place;
    },
    written: () => {},
    checkedPrompt: (prompt) => {
      if (!prompt.trim()) throw new Refused('blank');
      return prompt;
    },
  });
  const call = (args) => scheduleTask({ id: 'lead' }, { name: 'Digest', prompt: 'Summarise the week.', at: when(), ...args });
  return { state, made, destinations, call };
}

function refusal(call, args) {
  try {
    call(args);
  } catch (err) {
    if (err instanceof Refused) return err.message;
    throw err;
  }
  return assert.fail('it was not refused');
}

test("the task is made in the caller's place, for the minute asked, with its CLI and a catch-up", () => {
  const { made, destinations, call } = setup();
  const at = when(3 * DAY);
  assert.deepEqual(call({ at, prompt: 'Do it.' }), { scheduleId: 'task-1', runsAt: at, project: 'App', folder: '/work/app', cli: 'codex' });
  assert.deepEqual(made, [{ name: 'Digest', prompt: 'Do it.', every: 'once', runAt: at, cli: 'codex', catchUp: true, projectId: 'p1', trackId: 't1' }]);
  assert.deepEqual(
    destinations.map(([id, folder]) => [id, folder]),
    [['lead', '/work/app']],
  );
});

test("a date with no zone is the computer's time, and one with a zone is that instant", () => {
  const { made, call } = setup();
  const soon = new Date(Date.now() + 5 * DAY);
  const pad = (n) => String(n).padStart(2, '0');
  call({ at: `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:${pad(soon.getMinutes())}` });
  assert.equal(Date.parse(made[0].runAt), new Date(soon.getFullYear(), soon.getMonth(), soon.getDate(), soon.getHours(), soon.getMinutes()).getTime());
  const zoned = new Date(Date.now() + 4 * DAY);
  call({ at: zoned.toISOString().replace(/\.\d+Z$/, '+00:00') });
  assert.equal(made[1].runAt, new Date(Math.floor(zoned.getTime() / 1000) * 1000).toISOString());
});

test('a caller without a project gets a folder task, and the CLI it names wins', () => {
  const { made, state, call } = setup();
  state.place = { project: null, trackId: null, folder: '/work/app' };
  const result = call({ cli: 'claude' });
  assert.deepEqual([made[0].cwd, made[0].projectId, made[0].cli], ['/work/app', undefined, 'claude']);
  assert.deepEqual([result.project, result.cli], [null, 'claude']);
  state.session = { id: 'lead', projectPath: '/work/app' };
  assert.equal(call({}).cli, 'claude', "a session from before the CLI was recorded is Claude's");
});

test('what is not a session that runs, or has the tools off, or a CLI that is off, is refused', () => {
  const { state, made, call } = setup();
  assert.equal(refusal(call, { prompt: ' ' }), 'blank');
  state.session = null;
  assert.equal(refusal(call, {}), 'This session is not open in Axiboard. Open it there to use these tools.');
  state.session = { id: 'lead', projectPath: '/work/app', runtime: 'claude' };
  state.folders['/work/app'] = { agentSessions: false };
  assert.equal(refusal(call, {}), 'Starting sessions is turned off for this folder.');
  state.folders['/work/app'] = { agentSessions: true };
  state.place = { project: { id: 'p2', name: 'Other' }, trackId: null, folder: '/work/other' };
  state.folders['/work/other'] = { agentSessions: false };
  assert.equal(refusal(call, {}), 'Starting sessions is turned off for this folder.', 'also in the folder it would run in');
  state.folders['/work/other'] = { agentSessions: true };
  state.cliOff.add('claude');
  assert.equal(refusal(call, {}), "claude is turned off in Axiboard's settings.");
  assert.deepEqual(made, []);
});

test('a date that does not exist, or is too far, is refused', () => {
  const { made, call } = setup();
  assert.equal(refusal(call, { at: '2026-13-45T10:00' }), '"at" is not a date that exists.');
  assert.equal(refusal(call, { at: when(MAX_AHEAD_MS + DAY) }), '"at" is more than a year away.');
  assert.equal(made.length, 0);
  call({ at: when(MAX_AHEAD_MS - DAY) });
  assert.equal(made.length, 1, 'a day short of a year is fine');
});

test('only so many tasks may wait: those on, not yet run, and one-time', () => {
  const { state, made, call } = setup();
  const waiting = { every: 'once', enabled: true, lastRunAt: null };
  state.schedules = [...Array.from({ length: MAX_WAITING - 1 }, () => waiting), { ...waiting, enabled: false }, { ...waiting, lastRunAt: '2026-01-01T00:00:00.000Z' }, { ...waiting, every: 'day' }];
  call({});
  assert.equal(made.length, 1, 'those that do not wait do not count');
  state.schedules.push(waiting);
  assert.match(refusal(call, {}), /^50 one-time tasks are already waiting\./);
  assert.equal(made.length, 1);
});

test('what the schedules refuse is said as it is, and a call with no answer has a sentence', () => {
  const { state, call } = setup();
  state.createResult = { error: 'Pick a time that is still to come' };
  assert.equal(refusal(call, {}), 'Pick a time that is still to come');
  state.createResult = { ok: true };
  assert.equal(refusal(call, {}), 'Axiboard could not schedule this task.');
  state.createResult = { error: undefined };
  assert.equal(refusal(call, {}), 'Axiboard could not schedule this task.');
});

test("a review of the harness is the user's to schedule", () => {
  const { made, call } = setup();
  assert.match(refusal(call, { prompt: ' /review-sessions ' }), /^Only the user can schedule a review/);
  assert.deepEqual(made, []);
  call({ prompt: 'Say what /review-sessions does' });
  assert.equal(made.length, 1);
});
