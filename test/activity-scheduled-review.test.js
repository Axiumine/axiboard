// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A review of the harness as a scheduled task (src/main/activity/scheduled-review.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { activityDb, at, call, commit } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { ActivityService } = require(paths.file('src/main/activity/service'));
const { isReviewPrompt, withReviews } = require(paths.file('src/main/activity/scheduled-review'));
const { REVIEW_PROMPT } = require(paths.file('shared/src/activity-text'));

const APP = '/Users/demo/app';

/** The schedules of a project with one session, and one that is in no project. */
function rig({ agentSessions = true } = {}) {
  const { database } = activityDb();
  const db = { listProjects: () => [{ id: 'p1', root: APP }], getAllMeta: () => new Map(), getMeta: () => null, getCachedSessionInfo: () => null };
  const service = new ActivityService({ database, db, todosOf: () => [], progress: () => null });
  commit(service.store, { sessionId: 's1', projectPath: APP }, [call('a', at(1), 'Bash', 'ls')]);
  const target = { projectPath: APP, projectId: 'p1' };
  const launches = {
    review: { schedule: { id: 'review', name: 'Weekly', prompt: ` ${REVIEW_PROMPT}\n` }, target, runtime: 'claude' },
    digest: { schedule: { id: 'digest', prompt: 'Write a digest' }, target },
    folder: { schedule: { id: 'folder', prompt: REVIEW_PROMPT }, target: { projectPath: '/Users/demo/free', projectId: null } },
    gone: { error: 'Schedule not found' },
  };
  const recorded = [];
  const changed = [];
  let n = 0;
  const schedules = withReviews(
    {
      resolveScheduleLaunch: (id) => launches[id],
      recordScheduleRun: (...args) => {
        recorded.push(args);
        return args[0] !== null;
      },
    },
    { service, settingsFor: () => ({ agentSessions }), now: () => new Date(at(5)), newId: () => `r${++n}` },
    (id) => changed.push(id),
  );
  return { service, schedules, launches, recorded, changed };
}

test("a review's task is told what to read when it starts, and the review is kept once its session is there", () => {
  const { service, schedules, launches, recorded, changed } = rig();
  const launch = schedules.resolveScheduleLaunch('review');
  assert.match(launch.schedule.prompt, /these 1 sessions[^]*- s1\n[^]*\(review r1\)/);
  assert.deepEqual([launch.schedule.name, launch.runtime, launch.target], ['Weekly', 'claude', launches.review.target]);
  assert.equal(launches.review.schedule.prompt.trim(), REVIEW_PROMPT);
  assert.deepEqual(service.store.reviews('p1'), []);

  assert.equal(schedules.recordScheduleRun('review', 'new-1'), true);
  assert.deepEqual(service.store.reviews('p1'), [{ id: 'r1', projectId: 'p1', sessionId: 'new-1', at: at(5), scope: { sessionIds: ['s1'], until: at(5) } }]);
  assert.deepEqual([recorded, changed], [[['review', 'new-1']], ['p1']]);
  // The same run told twice, or one that was not prepared, is no other review.
  schedules.recordScheduleRun('review', 'new-2');
  assert.equal(service.store.reviews('p1').length, 1);
});

test('the next review does not read the ones before it', () => {
  const { service, schedules } = rig();
  schedules.resolveScheduleLaunch('review');
  schedules.recordScheduleRun('review', 'new-1');
  commit(service.store, { sessionId: 'new-1', projectPath: APP }, [call('b', at(4), 'Bash', 'pwd')]);
  assert.doesNotMatch(schedules.resolveScheduleLaunch('review').schedule.prompt, /new-1/);
});

test('a task that cannot be a review says why, and every other task is left as it is', () => {
  const { schedules, launches, recorded, service, changed } = rig();
  assert.equal(schedules.resolveScheduleLaunch('digest'), launches.digest);
  assert.equal(schedules.resolveScheduleLaunch('gone'), launches.gone);
  assert.deepEqual(schedules.resolveScheduleLaunch('folder'), { error: 'A review reads the sessions of a project: schedule it in one.' });
  assert.equal(schedules.recordScheduleRun('digest', 'd1'), true);
  assert.equal(schedules.recordScheduleRun(null, 'd2'), false);
  assert.deepEqual([recorded.length, changed], [2, []]);
  service.saveSetting('p1', 'review', 'off');
  assert.match(schedules.resolveScheduleLaunch('review').error, /Turn on the review/);
  assert.match(rig({ agentSessions: false }).schedules.resolveScheduleLaunch('review').error, /tools are turned off/);
});

test('the prompt of a review is known by itself, not in other words', () => {
  assert.deepEqual([REVIEW_PROMPT, `${REVIEW_PROMPT} now`, 'Review', undefined].map(isReviewPrompt), [true, false, false, false]);
});
