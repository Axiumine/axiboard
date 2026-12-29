// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task that comes due on a server starts here: no page hears of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startDueSchedules } from '../../src/engine/schedules.ts';

function setup(runSchedule) {
  const logs = [];
  const runs = [];
  let sink;
  startDueSchedules({
    addSink: (add) => (sink = add),
    launcher: {
      runSchedule: (...args) => {
        runs.push(args);
        return runSchedule();
      },
    },
    log: { warn: (...data) => logs.push(['warn', ...data]), error: (...data) => logs.push(['error', ...data]) },
  });
  return { emit: (channel, ...args) => sink(channel, args), runs, logs };
}
const due = { schedule: { id: 's1', name: 'Nightly' } };
const turn = () => new Promise((resolve) => setImmediate(resolve));

test('its session starts, with the trust of the attached folders recorded again', async () => {
  const { emit, runs, logs } = setup(() => Promise.resolve({ sessionId: 'a' }));
  emit('schedule-due', due);
  await turn();
  assert.deepEqual(runs, [['s1', { renewTrust: true }]]);
  assert.deepEqual(logs, []);
});

test('another event, a task with an error or none at all start nothing', () => {
  const { emit, runs } = setup(() => Promise.resolve({}));
  emit('projects-changed', due);
  emit('schedule-due');
  emit('schedule-due', {});
  emit('schedule-due', { ...due, error: 'The folder is gone' });
  assert.deepEqual(runs, []);
});

test('a session that does not start is said in the log', async () => {
  const refused = setup(() => Promise.resolve({ error: 'No CLI' }));
  refused.emit('schedule-due', due);
  const failed = setup(() => Promise.reject(new Error('boom')));
  failed.emit('schedule-due', due);
  await turn();
  assert.deepEqual(refused.logs, [['warn', '[schedule] Nightly: No CLI']]);
  assert.equal(failed.logs[0][0], 'error');
  assert.match(failed.logs[0][1], /Nightly did not start/);
});
