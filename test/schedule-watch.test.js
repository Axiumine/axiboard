// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The watch of the conditions: a task never starts again for what its own run did, and never loses what others did
// after that run ended.
const test = require('node:test');
const assert = require('node:assert/strict');
const { watchRig, REPO } = require('../testing/schedule-watch-rig');

test('the loop is closed: what the started session commits does not start the task again', async (t) => {
  const w = watchRig(t);
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'first look, nothing to compare yet');
  w.commit('theirs');
  assert.equal(await w.check(), 'new commits');
  assert.equal(await w.check(), 'new commits', 'nothing is kept of news that did not start yet');
  w.watch.started('task', 'new commits');
  assert.equal(w.text(), 'started: new commits');

  w.work(w.run('s1'));
  w.commit('its own');
  await w.finish('s1');
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null);
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'nothing new');
});

test('what others commit after the run ended starts the task, though its session is closed', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  await w.finish('s1');
  w.commit('theirs');
  await w.exit('s1');
  assert.equal(await w.check(), 'new commits');
});

test('a later turn of the same session does not take the state again', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  await w.finish('s1');
  w.work('s1');
  w.commit('asked for later');
  const reads = w.world.reads;
  await w.finish('s1');
  assert.equal(w.world.reads, reads, 'nothing is read');
  assert.equal(await w.check(), 'new commits');
});

test('a session that waits for the user is not finished: nothing is taken, nothing starts', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.work(w.run('s1'));
  // A blocked title, or a permission: idle, and asking.
  w.session('s1', { asking: true });
  await w.finish('s1');
  w.commit('half done');
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'the last run has not finished');
  assert.equal(w.awaiting(), 's1');
  assert.equal(w.world.reads, 1, 'and nothing is read for it');
  w.work('s1');
  w.commit('done');
  await w.finish('s1');
  assert.equal(await w.check(), null);
});

test('a question that arrives seconds after the title says idle stops the take', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.idle('s1');
  w.tick(4000);
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'the last run has not finished', 'the wait is part of the run');
  w.session('s1', { asking: true });
  await w.settle();
  assert.equal(w.awaiting(), 's1');
  assert.equal(w.world.reads, 0);
});

test('a session that works again during the wait, or during the read, is not finished', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.idle('s1');
  w.work('s1');
  await w.settle();
  assert.equal(w.world.reads, 0);

  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  await w.finish('s1');
  assert.equal(w.world.reads, 1);
  w.work('s1');
  answer();
  await w.flush();
  assert.equal(w.awaiting(), 's1');
  assert.equal(w.state(), null);
});

test('a turn that ends while the one before is still being read keeps its own wait', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  await w.finish('s1');
  w.work('s1');
  w.commit('its own');
  w.idle('s1');
  w.world.hold = null;
  answer();
  await w.flush();
  assert.equal(w.awaiting(), 's1');
  await w.settle();
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null);
});

test('background agents keep the run going', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.session('s1', { busy: true });
  w.event('cli-busy-state', 's1', false);
  await w.settle();
  assert.equal(w.awaiting(), 's1');
  w.session('s1', { busy: false });
  w.event('cli-subagent-state', 's1', false);
  await w.settle();
  assert.equal(w.awaiting(), null);
});

test('a session closed while it works is read; one closed at rest before any end of turn is not', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.commit('its own');
  await w.exit('s1');
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null, 'its commit is part of the state');

  // Closed during the wait after its turn: that is a finished run too.
  w.work(w.run('s2'));
  w.commit('its own too');
  w.idle('s2');
  await w.exit('s2');
  assert.equal(await w.check(), null);

  w.run('s3');
  const reads = w.world.reads;
  await w.exit('s3');
  assert.equal(w.world.reads, reads);
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null, 'with no state, the first check only looks');
});

test('a session closed while it asks is not read', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.session('s1', { asking: true });
  await w.exit('s1');
  assert.equal(w.world.reads, 0);
  assert.equal(w.awaiting(), null);
});

test('a session closed while the end of its turn is being read is read again', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  await w.finish('s1');
  await w.exit('s1');
  w.world.hold = null;
  answer();
  await w.flush();
  assert.equal(w.world.reads, 2);
  assert.deepEqual(w.state()[REPO].local, ['base']);
});

test('the run that is awaited follows the id of its session, at work or in the wait', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.sessions.set('s2', w.sessions.get('s1'));
  w.sessions.delete('s1');
  w.event('session-forked', 's1', 's2');
  assert.equal(w.awaiting(), 's2');
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'the last run has not finished');
  w.idle('s2');
  w.sessions.set('s3', w.sessions.get('s2'));
  w.sessions.delete('s2');
  w.event('session-detected', 's2', 's3');
  w.commit('its own');
  await w.settle();
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null);
});

test('after a restart with no end of turn, the first check only looks and the mark stays', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.run('s1');
  w.sessions.clear();
  w.commit('its own');
  assert.equal(await w.check(), null);
  assert.equal(w.awaiting(), 's1');
  w.commit('theirs');
  assert.equal(await w.check(), 'new commits');
});

test('a run that has not begun to work keeps its mark, so what it does later is not news', async (t) => {
  const w = watchRig(t);
  w.run('s1');
  assert.equal(await w.check(), null, 'a session still starting');
  assert.equal(w.awaiting(), 's1');
  w.work('s1');
  w.commit('its own');
  await w.finish('s1');
  assert.equal(await w.check(), null);
});

test('a session at rest that did work has finished, though its event was lost', async (t) => {
  const w = watchRig(t);
  w.run('s1');
  w.session('s1', { worked: true });
  w.commit('its own');
  assert.equal(await w.check(), null);
  assert.equal(w.awaiting(), null);
  assert.equal(await w.check(), null);
});

test('with the remote away at the end of the run, what it pushed is not news when it is back', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.work(w.run('s1'));
  w.world.remote.push('pushed by the run');
  w.world.remoteDown = true;
  await w.finish('s1');
  assert.deepEqual(Object.keys(w.state()[REPO]), ['local']);
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'could not check: the remote did not answer');
  w.world.remoteDown = false;
  assert.equal(await w.check(), null);
  w.world.remote.push('theirs');
  assert.equal(await w.check(), 'new commits');
});

test('heads that git cannot compare are not kept, so they are looked at again', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.world.cannotCompare = true;
  w.commit('theirs');
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'could not check: Git could not read the repository');
  assert.deepEqual(w.state()[REPO].local, ['base']);
  w.world.cannotCompare = false;
  assert.equal(await w.check(), 'new commits');
});

test('news from a signal that was read starts the task, though another was not', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.world.remoteDown = true;
  w.commit('theirs');
  assert.equal(await w.check(), 'new commits');
});

test('a "Run now" made while a check reads leaves it nothing to start for', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.commit('theirs');
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  const checking = w.check();
  await w.flush();
  w.run('by hand');
  answer();
  assert.equal(await checking, null);
  w.work('by hand');
  w.commit('its own');
  w.world.hold = null;
  await w.finish('by hand');
  assert.equal(await w.check(), null);
});

test('a "Run now" made while git compares the heads leaves the check nothing to start for', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.commit('theirs');
  let answer;
  w.world.holdCompare = new Promise((resolve) => {
    answer = resolve;
  });
  const checking = w.check();
  await w.flush();
  w.run('by hand');
  answer();
  assert.equal(await checking, null);
});

test('a first look overtaken by the switch or by a new condition takes nothing', async (t) => {
  const w = watchRig(t);
  w.watch.saved('task');
  w.world.off = true;
  await w.flush();
  assert.equal(w.world.reads, 0);
  w.world.off = false;
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  w.watch.saved('task');
  await w.flush();
  w.store.saveCondition('task', { commits: true, checks: false, pulls: true, command: null });
  answer();
  await w.flush();
  assert.equal(w.state(), null);
});

test('a condition changed or removed while a check reads drops what was read', async (t) => {
  const w = watchRig(t, ['task', 'gone']);
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  const changed = w.check();
  const gone = w.check('gone');
  await w.flush();
  w.store.saveCondition('task', { commits: true, checks: false, pulls: true, command: null });
  w.store.saveCondition('gone', null);
  answer();
  assert.equal(await changed, null);
  assert.equal(await gone, null);
  assert.equal(w.state(), null);
  assert.equal(await w.check('gone'), null);
});

test('a condition changed while the end of a run is read keeps its own empty state', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  await w.finish('s1');
  w.store.saveCondition('task', { commits: true, checks: false, pulls: true, command: null });
  answer();
  await w.flush();
  assert.equal(w.state(), null);
});

test('a check waits for the state that is being taken', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.work(w.run('s1'));
  w.commit('its own');
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  await w.finish('s1');
  const checking = w.check();
  w.world.hold = null;
  answer();
  assert.equal(await checking, null);
  assert.equal(w.text(), 'nothing new');
});

test('two tasks on one repository keep their own state', async (t) => {
  const w = watchRig(t, ['a', 'b']);
  await w.check('a');
  await w.check('b');
  w.work(w.run('s1', 'a'));
  w.commit('by the run of a');
  await w.finish('s1');
  assert.equal(await w.check('a'), null);
  assert.equal(await w.check('b'), 'new commits');
});

test('with conditions off nothing is read, at a check, at the end of a turn or at an exit', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.world.off = true;
  assert.equal(await w.check(), null);
  await w.finish('s1');
  w.watch.saved('task');
  await w.flush();
  w.event('session-forked', 's1', 's2');
  assert.equal(w.awaiting(), 's2', 'the id is followed all the same');
  w.sessions.set('s2', w.sessions.get('s1'));
  w.work('s2');
  await w.exit('s2');
  assert.equal(w.awaiting(), null);
  assert.equal(w.world.reads, 0);
});

test('switched off during the wait, the end of the turn is not read', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.idle('s1');
  w.world.off = true;
  await w.settle();
  assert.equal(w.world.reads, 0);
});

test('at most eight automatic starts in a day, then nothing is read until the next', async (t) => {
  const w = watchRig(t);
  await w.check();
  w.commit('theirs');
  for (let n = 0; n < 8; n += 1) {
    assert.equal(await w.check(), 'new commits', `start ${n + 1}`);
    w.watch.started('task', 'new commits');
  }
  const reads = w.world.reads;
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'daily limit of 8 starts reached');
  assert.equal(w.world.reads, reads);
  w.world.now = new Date(2026, 11, 2, 9, 0);
  assert.equal(await w.check(), 'new commits', 'what was not started is still news');
  w.watch.started('task', 'new commits');
  assert.equal(w.database.prepare('SELECT runCount FROM schedule_checks').get().runCount, 1);
});

test('a condition just saved waits for the run that is alive, and takes a first look', async (t) => {
  const w = watchRig(t);
  w.work(w.run('s1'));
  w.store.saveCondition('task', { commits: true, checks: false, pulls: true, command: null });
  w.watch.saved('task');
  await w.flush();
  assert.equal(w.awaiting(), 's1');
  assert.equal(w.world.reads, 0, 'not while it works');
  w.commit('its own');
  await w.finish('s1');
  assert.equal(await w.check(), null);
});

test('a condition saved while the last run is at rest or gone takes a first look, which never starts', async (t) => {
  const w = watchRig(t);
  w.watch.saved('task');
  await w.flush();
  assert.equal(w.world.reads, 1);
  assert.equal(w.text(), 'first look, nothing to compare yet');
  assert.equal(w.world.notified, 1);
  w.commit('theirs');
  w.watch.saved('task');
  await w.flush();
  assert.equal(w.awaiting(), null);

  w.run('s1');
  w.session('s1', { worked: true });
  w.world.remoteDown = true;
  w.watch.saved('task');
  await w.flush();
  assert.equal(w.awaiting(), 's1', 'the first look releases no run');
  assert.equal(w.text(), 'could not check: the remote did not answer');
});

test('the same job asked for twice before it began is one job', async (t) => {
  const w = watchRig(t);
  let answer;
  w.world.hold = new Promise((resolve) => {
    answer = resolve;
  });
  w.watch.saved('task');
  await w.flush();
  w.watch.saved('task');
  w.watch.saved('task');
  answer();
  await w.flush();
  await w.flush();
  assert.equal(w.world.reads, 2, 'one in flight and one waiting');
});

test('a read that fails is logged, and the next one still runs', async (t) => {
  const w = watchRig(t);
  const broken = new Error('boom');
  w.world.hold = Promise.reject(broken);
  w.world.hold.catch(() => {});
  assert.equal(await w.check(), null);
  assert.deepEqual(w.errors[0], ['[schedule] check of task failed', broken]);
  w.world.hold = null;
  assert.equal(await w.check(), null);
  assert.equal(w.text(), 'first look, nothing to compare yet');
});

test('events about sessions that nothing waits for do nothing', async (t) => {
  const w = watchRig(t);
  for (const [channel, ...args] of [['cli-busy-state', 'x', false], ['process-exited', 'x', 0], ['session-forked', 'x', 'y'], ['projects-changed'], ['cli-busy-state', 3, false]]) {
    w.event(channel, ...args);
  }
  await w.settle();
  assert.equal(w.world.reads, 0);
});
