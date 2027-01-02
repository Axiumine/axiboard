// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wait_until tool (agents/wait-tools.ts): what a session may wait for and what is refused, how it is put on the
// session tools, and what is read of a session that waits (agents/unattended-sessions.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const paths = require('../testing/paths');
const { unattendedDatabase } = require('./helpers/unattended-db');

const src = (name) => require(paths.file(`src/main/agents/${name}`));
const { WAIT_TOOL, waitFor, withWaitTools, timeAsked, waitTools } = src('wait-tools.ts');
const { Waits } = src('wait-until.ts');
const { runningSession, stateOf, tell } = src('unattended-sessions.ts');

const folder = path.resolve('/work/shop');
const now = new Date(2026, 4, 3, 14, 0).getTime();
const MINUTE = 60_000;

function world() {
  const projects = { me: 'shop', friend: 'shop', stranger: 'other', loose: null };
  const w = { stamped: [] };
  w.waits = new Waits({
    db: unattendedDatabase(),
    probes: {},
    wake: () => {},
    changed: () => {},
    now: () => now,
    newId: (() =>
      (
        (n) => () =>
          `w${n++}`
      )(0))(),
    log: { error: () => {} },
  });
  w.deps = {
    waits: w.waits,
    folderOf: (id) => (id === 'loose' ? null : folder),
    projectOf: (id) => projects[id] ?? null,
    stampOf: (file) => {
      w.stamped.push(file);
      return '5:6';
    },
    currentId: (id) => (id === 'temp' ? 'friend' : id),
    usageOf: (id) => (id === 'me' ? { agent: 'Builder' } : null),
    now: () => now,
  };
  w.ask = (args, caller = 'me') => waitFor(caller, args, w.deps);
  w.spec = () => w.waits.list().at(-1);
  return w;
}

test('a clock time is the next one, a date is that date, and words are no time', () => {
  assert.equal(timeAsked('15:30', now), new Date(2026, 4, 3, 15, 30).getTime());
  assert.equal(timeAsked('9:05', now), new Date(2026, 4, 4, 9, 5).getTime());
  assert.equal(timeAsked('14:00', now), new Date(2026, 4, 4, 14, 0).getTime());
  assert.equal(timeAsked('2026-05-03T16:00:00Z', now), Date.parse('2026-05-03T16:00:00Z'));
  assert.equal(timeAsked('tomorrow', now), null);
});

test('waiting for a time lasts until it, and the session is told to end its turn', () => {
  const w = world();
  const answer = w.ask({ for: 'time', at: ' 15:00 ' });
  assert.deepEqual(answer, { ok: true, value: { waiting: 'until May 3, 15:00', then: 'End your turn now: a message wakes you. Read it with read_messages.' } });
  assert.equal(w.spec().expiresAt, now + 61 * MINUTE);
  assert.equal(w.spec().projectId, 'shop');
});

test('a branch is waited for as that branch, and a pull request as that number', () => {
  const w = world();
  assert.equal(w.ask({ for: 'ci', branch: 'feat/cart-2.0' }).value.waiting, 'for the checks of branch feat/cart-2.0');
  assert.deepEqual(w.spec().spec, { kind: 'ci', folder, branch: 'feat/cart-2.0' });
  assert.equal(w.spec().expiresAt, now + 240 * MINUTE);
  w.ask({ for: 'ci', pullRequest: 12, branch: 'x', timeoutMinutes: 5 });
  assert.deepEqual(w.spec().spec, { kind: 'ci', folder, pullRequest: 12 });
  assert.equal(w.spec().expiresAt, now + 5 * MINUTE);
});

test('another session of the same project is waited for, under the id it has now', () => {
  const w = world();
  assert.equal(w.ask({ for: 'session', sessionId: 'temp' }).ok, true);
  assert.deepEqual(w.spec().spec, { kind: 'session', sessionId: 'friend' });
});

test('a file inside the folder is stamped as it is now', () => {
  const w = world();
  assert.equal(w.ask({ for: 'file', path: 'logs/out.log' }).ok, true);
  assert.deepEqual(w.spec().spec, { kind: 'file', path: path.join(folder, 'logs', 'out.log'), stamp: '5:6' });
  assert.equal(w.ask({ for: 'file', path: '..notes' }).ok, true, 'a name that begins with two dots is inside');
});

const refused = [
  ['nothing to wait for', {}, /"for"/],
  ['a thing it does not know', { for: 'toString' }, /"for"/],
  ['no time', { for: 'time' }, /"at" must be a time to come/],
  ['a time gone by', { for: 'time', at: '2020-01-01T00:00:00Z' }, /"at" must be a time to come/],
  ['a time beyond a day', { for: 'time', at: '2027-01-01T00:00:00Z' }, /a day at most/],
  ['more minutes than a day', { for: 'ci', branch: 'x', timeoutMinutes: 1441 }, /timeoutMinutes/],
  ['no session', { for: 'session' }, /another session of your project/],
  ['its own session', { for: 'session', sessionId: 'me' }, /another session of your project/],
  ["another project's session", { for: 'session', sessionId: 'stranger' }, /another session of your project/],
  ['a session from a caller with no project', { for: 'session', sessionId: 'loose' }, /another session of your project/, 'loose'],
  ['checks of nothing', { for: 'ci' }, /"branch" or a "pullRequest"/],
  ['a branch with shell characters', { for: 'ci', branch: 'x; rm -rf ~' }, /"branch" or a "pullRequest"/],
  ['checks from a caller with no folder', { for: 'ci', branch: 'x' }, /"branch" or a "pullRequest"/, 'loose'],
  ['no file', { for: 'file' }, /"path" is needed/],
  ['a file from a caller with no folder', { for: 'file', path: 'a' }, /"path" is needed/, 'loose'],
  ['the folder itself', { for: 'file', path: '.' }, /inside your folder/],
  ['the folder above', { for: 'file', path: '..' }, /inside your folder/],
  ['a file outside', { for: 'file', path: '../other/secret' }, /inside your folder/],
  ['an absolute file outside', { for: 'file', path: '/etc/passwd' }, /inside your folder/],
];
for (const [name, args, error, caller] of refused) {
  test(`waiting for ${name} is refused and nothing is kept`, () => {
    const w = world();
    const answer = w.ask(args, caller);
    assert.equal(answer.ok, false);
    assert.match(answer.error, error);
    assert.deepEqual([w.waits.list(), w.stamped], [[], []]);
  });
}

test('the limit of the waits is said to the session', () => {
  const w = world();
  for (let i = 0; i < 3; i++) w.ask({ for: 'ci', branch: 'x' });
  assert.deepEqual(w.ask({ for: 'ci', branch: 'x' }), { ok: false, error: 'This session already waits for 3 things.' });
});

function decorated(deps, caller = { ok: true, callerId: 'me' }) {
  const calls = [];
  const control = {
    checkCaller: () => caller,
    call: async (...args) => {
      calls.push(args);
      return args[1] === 'broken' ? { ok: false, error: 'no' } : { ok: true, value: { quotas: 1 } };
    },
    toolsFor: async () => [{ name: 'read_axiboard' }],
    shared: { live: { currentId: (id) => (id === 'temp' ? 'me' : id) } },
  };
  return { control: withWaitTools(control, () => deps), calls };
}

test('wait_until is offered with the other tools and answered here, under the current id of the caller', async () => {
  const w = world();
  const { control, calls } = decorated(w.deps);
  assert.deepEqual(
    (await control.toolsFor({})).map((tool) => tool.name),
    ['read_axiboard', WAIT_TOOL.name],
  );
  assert.equal((await control.call('temp', 'wait_until', { for: 'ci', branch: 'x' })).ok, true);
  assert.equal(w.waits.list()[0].sessionId, 'me');
  assert.deepEqual(calls, []);
});

test('a session that may not use the tools cannot wait, and no one can before the app has made the waits', async () => {
  const w = world();
  const off = { ok: false, error: 'Tools are off.' };
  assert.deepEqual(await decorated(w.deps, off).control.call('me', 'wait_until', {}), off);
  assert.deepEqual(await decorated(null).control.call('me', 'wait_until', {}), { ok: false, error: 'Axiboard cannot wait now.' });
  assert.equal(waitTools.deps, null);
});

test('read_axiboard adds what the agent of the session used, and other calls are passed as they are', async () => {
  const w = world();
  const { control, calls } = decorated(w.deps);
  const context = { signal: new AbortController().signal };
  assert.deepEqual(await control.call('temp', 'read_axiboard', {}, context), { ok: true, value: { quotas: 1, agentUsage: { agent: 'Builder' } } });
  assert.equal(calls[0][3], context);
  assert.deepEqual(await control.call('friend', 'read_axiboard', {}), { ok: true, value: { quotas: 1 } });
  assert.deepEqual(await control.call('me', 'broken', {}), { ok: false, error: 'no' });
  assert.deepEqual(await control.call('me', 'list_projects', {}), { ok: true, value: { quotas: 1 } });
  assert.deepEqual(await decorated(null).control.call('me', 'read_axiboard', {}), { ok: true, value: { quotas: 1 } });
});

test('a running session is found by its first id or the one its CLI gave it, never an exited one', () => {
  const live = new Map([
    ['a', { exited: false }],
    ['b', { exited: true, realSessionId: 'x' }],
    ['c', { exited: false, realSessionId: 'x' }],
  ]);
  assert.equal(runningSession(live, 'a'), live.get('a'));
  assert.equal(runningSession(live, 'x'), live.get('c'));
  assert.equal(runningSession(live, 'b'), null);
});

test('a session waits for the user before it is at work, and at work before it is idle', () => {
  assert.equal(stateOf(null), 'ended');
  assert.equal(stateOf({ exited: true }), 'ended');
  for (const flag of ['_needsAttention', '_titleAttention', '_confirming']) assert.equal(stateOf({ [flag]: true, _cliBusy: true }), 'waiting');
  assert.equal(stateOf({ _cliBusy: true }), 'working');
  assert.equal(stateOf({ _subagentsBusy: true }), 'working');
  assert.equal(stateOf({}), 'idle');
});

test('a session that awaits something is not idle; in a circle it is one for the session it waits for in turn alone', () => {
  const _awaiting = { since: 1, until: 2, for: [] };
  assert.equal(stateOf({ _awaiting }), 'awaiting');
  assert.equal(stateOf({ _awaiting, _cliBusy: true }), 'working');
  assert.equal(stateOf({ _awaiting, _needsAttention: true }), 'waiting');
  const inCircle = { _awaiting, _inCircle: true };
  for (const waiter of [undefined, null, { _awaiting }]) assert.equal(stateOf(inCircle, waiter), 'awaiting', 'seen from outside');
  assert.equal(stateOf(inCircle, inCircle), 'circle');
  assert.equal(stateOf({ _awaiting }, inCircle), 'awaiting', 'what it waits for is not in it');
});

test('a word to a running session is typed, one to an ended session resumes it, and a failed resume is said', async () => {
  const typed = [];
  const resumed = [];
  const sessions = (state, answer = {}) => ({
    state: () => state,
    type: (...args) => typed.push(args),
    resume: async (...args) => {
      resumed.push(args);
      return answer;
    },
  });
  assert.equal(await tell(sessions('idle'), 's', 'go'), null);
  assert.equal(await tell(sessions('ended'), 's', 'go'), null);
  assert.equal(await tell(sessions('ended', { error: 'No conversation.' }), 's', 'go'), 'No conversation.');
  assert.deepEqual(typed, [['s', 'go']]);
  assert.equal(resumed.length, 2);
});
