// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one-shot scheduled task in projects.js: made for a time to come, due once, armed again by a later time.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test('a one-shot schedule is made for a time to come, comes due once, and a later time arms it again', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const DAY = 24 * 60 * 60 * 1000;
    const runAt = new Date(Date.now() + 2 * DAY);
    runAt.setSeconds(40, 0);
    const made = projects.createSchedule({ name: 'Once', prompt: 'x', projectId: project.id, every: 'once', runAt: runAt.toISOString(), catchUp: true });
    assert.equal(made.error, undefined);
    const { schedule } = made;
    const minute = new Date(runAt);
    minute.setSeconds(0, 0);
    assert.deepEqual([schedule.every, schedule.runAt, schedule.atHour, schedule.cron], ['once', minute.toISOString(), null, null]);
    assert.deepEqual(projects.dueSchedules(minute), [schedule.id], 'in its minute');
    assert.deepEqual(projects.dueSchedules(new Date(minute.getTime() + 60000)), [], 'not in the next');
    projects.recordScheduleRun(schedule.id, 'by-hand');
    assert.deepEqual(projects.dueSchedules(minute), [schedule.id], 'a run by hand before its time does not use it up');
    assert.deepEqual(
      projects.dueSchedules(minute, () => true),
      [schedule.id],
      'a hand-made run that is still going does not take its only run',
    );
    // It ran at its time: it is not due again, and its next run is none.
    t.db.updateSchedule(schedule.id, { lastRunAt: minute.toISOString() });
    assert.deepEqual(projects.dueSchedules(minute), []);
    assert.deepEqual(projects.missedSchedules(new Date(minute.getTime() + DAY)), []);
    // A later time arms it again, and the row keeps its time when only its name changes.
    assert.match(projects.updateSchedule(schedule.id, { runAt: new Date(Date.now() - DAY).toISOString() }).error, /still to come/);
    const later = new Date(minute.getTime() + DAY);
    assert.equal(projects.updateSchedule(schedule.id, { every: 'once', runAt: later.toISOString() }).schedule.runAt, later.toISOString());
    assert.deepEqual(projects.dueSchedules(later), [schedule.id]);
    assert.equal(projects.updateSchedule(schedule.id, { name: 'Renamed' }).schedule.runAt, later.toISOString());
    // Missed with the app closed: due at its time, asked to catch up, never run.
    t.db.rows.schedules.find((row) => row.id === schedule.id).created = new Date(Date.now() - DAY).toISOString();
    assert.deepEqual(projects.missedSchedules(new Date(later.getTime() + 60000)), [schedule.id]);
    assert.deepEqual(
      projects.missedSchedules(new Date(later.getTime() + 60000), () => true),
      [schedule.id],
      'also with a run still going',
    );
    // A repeating schedule can become a one-shot and back.
    const daily = projects.createSchedule({ name: 'Daily', prompt: 'x', projectId: project.id, every: 'day', atHour: 9 }).schedule;
    assert.equal(projects.updateSchedule(daily.id, { every: 'once' }).error, 'Pick the date and time of the run');
    assert.equal(projects.updateSchedule(daily.id, { every: 'once', runAt: later.toISOString() }).schedule.atHour, null);
    assert.deepEqual(projects.updateSchedule(daily.id, { every: 'week', weekday: 2 }).schedule.runAt, null);
    assert.equal(projects.createSchedule({ name: 'Past', prompt: 'x', projectId: project.id, every: 'once', runAt: new Date(Date.now() - DAY).toISOString() }).error, 'Pick a time that is still to come');
  } finally {
    t.cleanup();
  }
});
