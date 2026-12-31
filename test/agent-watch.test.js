// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions do that changes what is shown of their agents (src/main/agents/agent-watch.ts), with a clock of its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createAgentWatch } = require(paths.file('src/main/agents/agent-watch.ts'));

function watch({ sweep = () => {} } = {}) {
  const timers = [];
  const changed = [];
  const errors = [];
  const swept = [];
  const sink = createAgentWatch({
    linkOf: (id) => ({ a1: { profileId: 'A' }, a2: { profileId: 'A' }, b1: { profileId: 'B' } })[id] ?? null,
    changed: (profileId) => changed.push(profileId),
    sweep: () => {
      swept.push(true);
      sweep();
    },
    setTimeout: (run, ms) => timers.push({ run, ms }),
    log: { error: (...args) => errors.push(args) },
  });
  const fire = () => timers.splice(0).forEach((timer) => timer.run());
  return { sink, timers, changed, errors, swept, fire };
}

test('a burst of events tells the windows once, naming the one agent or none', () => {
  const { sink, timers, changed, fire } = watch();
  sink('cli-busy-state', ['a1', true]);
  sink('terminal-notification', ['a2']);
  assert.deepEqual([timers.length, timers[0].ms], [1, 500]);
  fire();
  assert.deepEqual(changed, ['A']);
  sink('process-exited', ['a1']);
  sink('session-forked', ['plain', 'b1']);
  fire();
  assert.deepEqual(changed, ['A', null]);
  sink('session-detected', ['a1', 'a2']);
  fire();
  assert.deepEqual(changed, ['A', null, 'A']);
});

test('sessions without an agent, other events and arguments that are no ids tell nothing', () => {
  const { sink, timers } = watch();
  sink('cli-busy-state', ['plain']);
  sink('cli-busy-state', [42]);
  sink('session-forked', [undefined, null]);
  sink('status-update', ['a1']);
  sink('cli-busy-state', ['plain', 'a1']);
  assert.equal(timers.length, 0, 'only the first argument is an id outside the two that name two');
});

test('the old files are looked over once a minute at most, and a failure is logged', () => {
  let fail = true;
  const { sink, timers, swept, errors, fire } = watch({
    sweep: () => {
      if (fail) throw new Error('denied');
    },
  });
  sink('projects-changed', []);
  sink('projects-changed', []);
  assert.deepEqual([timers.length, timers[0].ms, swept.length], [1, 60_000, 0]);
  fire();
  assert.equal(errors.length, 1);
  fail = false;
  sink('projects-changed', []);
  fire();
  assert.deepEqual([swept.length, errors.length], [2, 1]);
});
