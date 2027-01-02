// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unread and needs-you marks of a server, which has no page to keep them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { keepNotices } from '../../src/engine/notices.ts';

function setup(t, kept, states = () => Promise.resolve(null)) {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-notices-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  const file = path.join(made, 'notices.json');
  if (kept !== undefined) fs.writeFileSync(file, kept);
  const published = [];
  const warnings = [];
  let sink;
  keepNotices({ addSink: (add) => (sink = add), publish: (notices) => published.push(notices), states, file, log: { warn: (...data) => warnings.push(data) } });
  const emit = (channel, ...args) => sink(channel, args);
  return { emit, published, warnings, file, last: () => published.at(-1) };
}

test('what was kept is told at the start', (t) => {
  assert.deepEqual(setup(t, '{"ready":["a",1],"attention":["b"]}').last(), { ready: ['a'], attention: ['b'] });
  assert.deepEqual(setup(t, 'not json').last(), { ready: [], attention: [] });
  assert.deepEqual(setup(t, '7').last(), { ready: [], attention: [] });
  assert.deepEqual(setup(t).last(), { ready: [], attention: [] });
});

test('a turn that ends unseen leaves an answer to read, and a new turn takes it away', (t) => {
  const { emit, last, published, file } = setup(t);
  emit('cli-busy-state', 'a', false);
  emit('cli-busy-state', 'a', true);
  emit('cli-busy-state', 'a', true);
  assert.equal(published.length, 1);
  emit('cli-busy-state', 'a', false);
  assert.deepEqual(last(), { ready: ['a'], attention: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), last());
  emit('cli-busy-state', 'a', true);
  assert.deepEqual(last(), { ready: [], attention: [] });
});

test('what a CLI says: it waits, it has finished, it was answered', (t) => {
  const { emit, last } = setup(t);
  emit('terminal-notification', 'a', 'needs you', 'attention');
  assert.deepEqual(last().attention, ['a']);
  emit('terminal-notification', 'a', '', 'answered');
  assert.deepEqual(last().attention, []);
  emit('terminal-notification', 'b', 'done', 'idle');
  assert.deepEqual(last().ready, ['b']);
  emit('terminal-notification', 'b', 'title', 'other');
  assert.deepEqual(last(), { ready: ['b'], attention: [] });
});

test('a turn that ends while the session awaits something is unread only once it awaits nothing more', (t) => {
  const { emit, last } = setup(t);
  emit('cli-busy-state', 'a', true);
  emit('session-awaiting', 'a', { since: 1, until: 2, for: [] }, null);
  emit('cli-busy-state', 'a', false);
  emit('terminal-notification', 'a', 'done', 'idle');
  assert.deepEqual(last().ready, []);
  // A new id keeps what it awaits.
  emit('session-forked', 'a', 'b');
  emit('session-forked', 'nothing', 'else');
  emit('session-awaiting', 'b', null, null);
  assert.deepEqual(last().ready, ['b']);
  // Gone back to work before the wait was over: the end of that turn is the end.
  emit('cli-busy-state', 'c', true);
  emit('session-awaiting', 'c', { since: 1 }, null);
  emit('session-awaiting', 'c', null, null);
  emit('session-awaiting', 'c', null, null);
  assert.deepEqual(last().ready, ['b']);
  // The answer to what the user wrote meanwhile is told at once.
  emit('session-awaiting', 'd', { since: 1, answering: true }, null);
  emit('cli-busy-state', 'd', true);
  emit('cli-busy-state', 'd', false);
  assert.deepEqual(last().ready, ['b', 'd']);
  // A process that is over ends no turn, and one on a screen leaves nothing unread.
  emit('session-awaiting', 'e', { since: 1 }, null);
  emit('process-exited', 'e', 0);
  emit('session-awaiting', 'e', null, null);
  emit('remote-viewing', ['f']);
  emit('session-awaiting', 'f', { since: 1 }, null);
  emit('session-awaiting', 'f', null, null);
  assert.deepEqual(last().ready, ['b', 'd']);
});

test('a session on a screen is seen: opening it clears its marks, and it gets no new ones', (t) => {
  const { emit, last } = setup(t, '{"ready":["a","b"],"attention":["a"]}');
  emit('remote-viewing', ['a']);
  assert.deepEqual(last(), { ready: ['b'], attention: [] });
  emit('terminal-notification', 'a', '', 'attention');
  emit('terminal-notification', 'a', '', 'idle');
  emit('cli-busy-state', 'a', true);
  emit('cli-busy-state', 'a', false);
  assert.deepEqual(last(), { ready: ['b'], attention: [] });
  // Marked by hand while open, it stays marked: it was on screen already.
  emit('remote-mark-read', 'a', false);
  emit('remote-viewing', ['a']);
  assert.deepEqual(last().ready, ['b', 'a']);
  emit('remote-mark-read', 'b', true);
  assert.deepEqual(last().ready, ['a']);
});

test('a session that changes id keeps its marks; other events change nothing', (t) => {
  const { emit, last, published } = setup(t, '{"ready":["old"],"attention":["old"]}');
  emit('session-detected', 'old', 'new');
  assert.deepEqual(last(), { ready: ['new'], attention: ['new'] });
  emit('session-forked', 'new', 'new');
  const count = published.length;
  emit('projects-changed', 'x');
  emit('cli-busy-state', 7, true);
  assert.equal(published.length, count);
});

test('as many are kept as the desktop app keeps, and a file that cannot be written is said', (t) => {
  const { emit, last, warnings, file } = setup(t);
  for (let i = 0; i < 205; i++) emit('remote-mark-read', `s${i}`, false);
  assert.equal(last().ready.length, 200);
  assert.equal(last().ready[0], 's5');
  fs.rmSync(file);
  fs.mkdirSync(file);
  emit('remote-mark-read', 'one-more', false);
  assert.equal(warnings.length, 1);
  assert.equal(last().ready.at(-1), 'one-more');
});

/** What the sessions that run are, answered when the test says. */
function later() {
  const asked = { times: 0 };
  let give;
  let fail;
  const answer = new Promise((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  const states = () => {
    asked.times += 1;
    return answer;
  };
  /** Once the answer is read: what follows a promise runs before a timer does. */
  const answered = async (settle) => {
    settle();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { states, asked, give: (value) => answered(() => give(value)), fail: (error) => answered(() => fail(error)) };
}

test('after a restart a session that no longer runs waits for nobody; its unread answer stays', async (t) => {
  const running = later();
  const { last, published, file, emit } = setup(t, '{"ready":["dead","kept"],"attention":["dead","over","kept"]}', running.states);
  assert.deepEqual(last().attention, ['dead', 'over', 'kept']);
  // One that asks before the sessions are read keeps its mark: it is not of before.
  emit('terminal-notification', 'new', '', 'attention');
  await running.give([{ sessionId: 'kept', exited: false }, { sessionId: 'over', exited: true }, { sessionId: 7 }, null]);
  assert.deepEqual(last(), { ready: ['dead', 'kept'], attention: ['kept', 'new'] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), last());
  assert.equal(published.length, 3);
});

test('a mark is kept where the sessions that run cannot be told, which is said', async (t) => {
  for (const [settle, warned] of [
    [(running) => running.give(undefined), 0],
    [(running) => running.fail(new Error('no engine')), 1],
  ]) {
    const running = later();
    const { last, published, warnings } = setup(t, '{"attention":["a"]}', running.states);
    await settle(running);
    assert.deepEqual(last().attention, ['a']);
    assert.equal(published.length, 1);
    assert.equal(warnings.length, warned);
  }
});

test('with nothing that waits nobody is asked, and a process that ends waits no more', (t) => {
  const running = later();
  const { emit, last } = setup(t, '{"ready":["a"]}', running.states);
  assert.equal(running.asked.times, 0);
  emit('terminal-notification', 'a', '', 'attention');
  emit('process-exited', 'a', 0);
  assert.deepEqual(last(), { ready: ['a'], attention: [] });
});
