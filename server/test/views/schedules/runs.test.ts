// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a task runs next, ran last, and why its checks did not start it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import { checkTime } from '../../../../src/common/schedule-timing';
import { lastCheckLabel, lastRunLabel, nextRunLabel, pausedText, skipLines } from '../../../src/views/schedules/runs';
import { PROJECT } from '../fixtures';
import { SCHEDULE } from './fixtures';

const other = (more: Partial<Schedule>): Schedule => ({ ...SCHEDULE, ...more });
const NOW = new Date(2026, 0, 5, 8, 0).getTime();

test('why a task does not start, as the desktop says it', () => {
  const tracks: Project['tracks'] = [{ id: 't1', name: 'Docs', status: 'done', cwd: null, cli: null, sessions: [] }];
  assert.equal(pausedText(SCHEDULE, PROJECT), '');
  assert.equal(pausedText(SCHEDULE, undefined), '');
  assert.equal(pausedText(other({ enabled: false }), PROJECT), 'off');
  assert.equal(pausedText(SCHEDULE, { ...PROJECT, status: 'done' }), 'paused: project done');
  assert.equal(pausedText(other({ trackId: 't1' }), { ...PROJECT, tracks }), 'paused: track done');
  assert.equal(pausedText(other({ conditionsOff: true }), PROJECT), 'paused: conditions are off');
});

test('when it runs next by its timing, and why there is no next run', () => {
  assert.match(nextRunLabel(SCHEDULE, NOW), /^today 9:30/);
  assert.equal(nextRunLabel(other({ every: 'cron', cron: 'x' }), NOW), 'never');
  const once = other({ every: 'once', runAt: new Date(2026, 0, 1, 9, 0).toISOString() });
  assert.equal(nextRunLabel(once, NOW), 'missed');
  assert.equal(nextRunLabel({ ...once, lastRunAt: new Date(2026, 0, 1, 9, 1).toISOString() }, NOW), 'done');
});

test('when it ran last', () => {
  assert.equal(lastRunLabel(SCHEDULE, NOW), 'never');
  assert.equal(lastRunLabel(other({ lastRunAt: new Date(NOW - 5 * 60_000).toISOString() }), NOW), '5m ago');
});

test('a check is said with its time, and its date when it was not today', () => {
  const early = new Date(2026, 0, 5, 7, 15).toISOString();
  const before = new Date(2026, 0, 3, 7, 15).toISOString();
  assert.match(checkTime(early, NOW), /^7:15/);
  assert.match(checkTime(before, NOW), /^Jan 3, 7:15/);
  assert.match(lastCheckLabel(other({ lastCheck: { at: early, text: 'nothing new' } }), NOW), /^Last check 7:15.*: nothing new$/);
  assert.equal(lastCheckLabel(other({ lastCheck: { at: early, text: 'x' }, conditionsOff: true }), NOW), '');
  assert.equal(lastCheckLabel(SCHEDULE, NOW), '');
  const [once, twice] = skipLines(
    [
      { at: early, text: 'nothing new', times: 1 },
      { at: before, text: 'quota', times: 2 },
    ],
    NOW,
  );
  assert.match(once ?? '', /nothing new$/);
  assert.match(twice ?? '', /^Jan 3, .*: quota \(2 checks in a row\)$/);
});
