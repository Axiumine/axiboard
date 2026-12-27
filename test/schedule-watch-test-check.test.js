// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Test check" of the watch of the conditions: what a check would say now, without starting or keeping anything.
const test = require('node:test');
const assert = require('node:assert/strict');
const { watchRig, REPO } = require('../testing/schedule-watch-rig');

const CONDITION = { commits: true, checks: false, pulls: false, command: null };
const PLACE = { cwd: REPO, folders: [REPO] };

test('"Test check" of an unsaved task has nothing to compare with, and says what it could not read', async (t) => {
  const w = watchRig(t);
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, null), { starts: false, lines: ['Would not start: first look, nothing to compare yet'] });
  w.world.remoteDown = true;
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, null), { starts: false, lines: ['Would not start: could not check: the remote did not answer'] });
});

test('"Test check" of a saved task says whether it would start, and keeps nothing', async (t) => {
  const w = watchRig(t);
  await w.check();
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, 'task'), { starts: false, lines: ['Would not start: nothing new'] });
  const before = w.state();
  w.commit('theirs');
  w.world.remoteDown = true;
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, 'task'), {
    starts: true,
    lines: ['Would start now: new commits', 'Could not check: the remote did not answer'],
  });
  w.world.remoteDown = false;
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, 'task'), { starts: true, lines: ['Would start now: new commits'] });
  assert.deepEqual(w.state(), before);
  assert.equal(w.text(), 'first look, nothing to compare yet');
  // A condition not saved yet would start from a new state.
  const other = { ...CONDITION, pulls: true };
  assert.deepEqual(await w.watch.test(PLACE, other, 'task'), { starts: false, lines: ['Would not start: first look, nothing to compare yet'] });
});

test('"Test check" says what holds a saved task back: a run not over, or the starts of the day', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.work(w.run('s1'));
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, 'task'), { starts: false, lines: ['Would not start: the last run has not finished'] });
  assert.equal(w.awaiting(), 's1');
  for (let i = 0; i < 8; i += 1) w.watch.started('task', 'new commits');
  assert.deepEqual(await w.watch.test(PLACE, CONDITION, 'task'), { starts: false, lines: ['Would not start: daily limit of 8 starts reached'] });
});
