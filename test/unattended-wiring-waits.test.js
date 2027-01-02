// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/unattended-wiring.ts, when a wait is over: who is told, who is typed to or resumed, and what is only said to the
// user, plus Continue at, Send back and the morning summary as the app does them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { world, outside, folder, NOW, TICK_MS, FactoryStore } = require('./helpers/unattended-wiring-world');

const HOUR = 3_600_000;

/** A wait already in the database, as after a restart of the app. */
function waiting(h, spec, { sessionId = 's', expiresAt = NOW + HOUR, id = 'w' } = {}) {
  h.db.prepare('INSERT INTO agent_waits VALUES (?, ?, ?, ?, ?, ?)').run(id, sessionId, 'p', JSON.stringify(spec), NOW - HOUR, expiresAt);
}

const left = (h) => h.db.prepare('SELECT COUNT(*) AS n FROM agent_waits').get().n;
const said = (h) => h.notices.map(([sessionId, notice]) => [sessionId, notice.body]);
const running = (h, id = 's', more = {}) => h.active.set(id, { projectId: 'p', projectPath: '/fern', _cliBusy: false, ...more });
const saved = (h, id = 's') => (h.cached[id] = { summary: 'Fix the cart', projectPath: '/fern', runtime: 'claude' });
const done = { kind: 'time', at: NOW };

test('a session that runs gets a message in its squad and the line that wakes it, a squad of its own when it had none', async (t) => {
  const h = world(t);
  running(h);
  waiting(h, done);
  await h.tick(() => h.typed.length);
  const [message] = h.posted;
  assert.deepEqual([message.from, message.to, message.subject], ['axiboard', 'lead', 'What you waited for']);
  assert.match(message.body, /^It is /);
  assert.equal(h.meta.s.squadId, message.squadId);
  assert.equal(h.meta.s.launchedBy, null);
  assert.deepEqual(h.typed, [['s', 'axiboard: message 0001 from axiboard. Run the read_messages tool.']]);
  assert.equal(left(h), 0);
});

test('a session in a squad is written to in it, under its name', async (t) => {
  const h = world(t);
  running(h);
  h.meta.s = { squadId: 'q', squadName: 'tests', launchedBy: 'lead-id' };
  waiting(h, done);
  await h.tick(() => h.typed.length);
  assert.deepEqual([h.posted[0].squadId, h.posted[0].to, h.meta.s.launchedBy], ['q', 'tests', 'lead-id']);
});

test('a session that is not running any more is not resumed: the user is told', async (t) => {
  const h = world(t);
  waiting(h, done);
  await h.tick(() => h.notices.length);
  assert.match(said(h)[0][1], /^It is .* The session that waited is not running any more\.$/);
  assert.deepEqual([h.launched, h.typed], [[], []]);
});

test('continue: a running session is typed to', async (t) => {
  const h = world(t);
  running(h);
  waiting(h, { kind: 'continue', at: NOW });
  await h.tick(() => h.typed.length);
  assert.deepEqual(h.typed, [['s', 'axiboard: the usage limit has reset. Continue where you stopped.', { keep: true }]]);
});

test('continue: a closed session of an agent, whose permissions are kept, is resumed with the line; a failure is said', async (t) => {
  const h = world(t);
  saved(h);
  h.links.s = { choices: { permissionMode: 'plan' } };
  waiting(h, { kind: 'continue', at: NOW });
  await h.tick(() => h.launched.length);
  await h.settle();
  assert.deepEqual(h.launched[0][0], { mode: 'resume', sessionId: 's', initialPrompt: 'axiboard: the usage limit has reset. Continue where you stopped.' });
  assert.deepEqual(h.notices, []);
  h.launch = () => ({ error: 'The folder is gone.' });
  waiting(h, { kind: 'continue', at: NOW }, { id: 'w2' });
  await h.tick(() => h.notices.length);
  assert.deepEqual(said(h), [['s', 'The session could not continue: The folder is gone.']]);
});

test('continue: a closed session whose permissions are not kept is never resumed by itself', async (t) => {
  const h = world(t);
  saved(h);
  h.links.s = { choices: null };
  waiting(h, { kind: 'continue', at: NOW });
  await h.tick(() => h.notices.length);
  assert.deepEqual(h.launched, []);
  assert.match(said(h)[0][1], /Open the session to continue: Axiboard does not resume it by itself/);
});

test('continue: after its time limit, as when the app was closed for days, it only says so', async (t) => {
  const h = world(t);
  running(h);
  waiting(h, { kind: 'continue', at: NOW - 3 * HOUR }, { expiresAt: NOW - HOUR });
  await h.tick(() => h.notices.length);
  assert.deepEqual([h.typed, h.launched], [[], []]);
  assert.match(said(h)[0][1], /the session was not continued/);
});

test('a session that changes its id takes its waits and its handed over task with it', async (t) => {
  const h = world(t);
  waiting(h, { kind: 'session', sessionId: 'other' }, { sessionId: 'temp' });
  h.db.prepare("INSERT INTO agent_night_items (id, batchId, projectId, source, text, entryId, profileId, startAt, until, parallel, status, sessionId) VALUES ('n', 'b', 'p', 'todo', 't', 'e', 'a', 0, 1, 1, 'review', 'temp')").run();
  h.say('session-detected', 'temp', 'real');
  h.say('session-forked', 'other', 'forked');
  h.say('session-forked', 5, 'x');
  h.say('session-detected', 'real', undefined);
  h.say('cli-busy-state', 'real', 'other');
  const wait = h.db.prepare('SELECT sessionId, spec FROM agent_waits').get();
  assert.deepEqual([wait.sessionId, JSON.parse(wait.spec).sessionId], ['real', 'forked']);
  assert.equal(h.db.prepare('SELECT sessionId FROM agent_night_items').get().sessionId, 'real');
});

test('the windows see a session by its name, from what it is called, its saved conversation or its id', async (t) => {
  const h = world(t);
  saved(h, 'b');
  running(h, 'live', { realSessionId: 'real-one', runtime: 'codex' });
  running(h, 'a-very-long-id');
  h.meta.b = { name: 'Release notes' };
  for (const [index, sessionId] of ['b', 'real-one', 'a-very-long-id', 'vanished-session'].entries()) waiting(h, { kind: 'time', at: NOW + HOUR }, { sessionId, id: `w${index}` });
  const { waits } = await h.invoke('get-unattended-state');
  assert.deepEqual(
    waits.map((wait) => wait.session),
    ['Release notes', 'real-one', 'a-very-l', 'vanished'],
  );
});

test("Send back keeps the text in a private file of the app's, with secrets masked, and only for a linked request", async (t) => {
  const h = world(t);
  const repo = folder();
  h.cached.s = { projectPath: repo };
  running(h);
  const url = 'https://github.com/fernwood-example/shop/pull/7';
  h.db.prepare("INSERT INTO session_pull_requests (sessionId, url, linkedAt) VALUES ('s', ?, 'now')").run(url);
  assert.deepEqual(await h.invoke('send-back-pull-request', 's', url), { ok: true });
  const dir = path.join(h.userData, 'send-back');
  const [name] = fs.readdirSync(dir);
  const text = fs.readFileSync(path.join(dir, name), 'utf8');
  assert.ok(text.includes('> unit 7') && !text.includes('ghp_abcdefghij'), text);
  if (process.platform !== 'win32') assert.deepEqual([fs.statSync(dir).mode & 0o777, fs.statSync(path.join(dir, name)).mode & 0o777], [0o700, 0o600]);
  assert.ok(h.typed[0][1].includes(path.join(dir, name)));
  for (const [sessionId, address] of [
    ['s', `${url}0`],
    ['other', url],
  ]) {
    assert.match((await h.invoke('send-back-pull-request', sessionId, address)).error, /not linked/);
  }
  h.cached.s = { projectPath: path.join(repo, 'gone') };
  assert.match((await h.invoke('send-back-pull-request', 's', url)).error, /folder is gone/);
  h.cached.s = undefined;
  assert.match((await h.invoke('send-back-pull-request', 's', url)).error, /folder is gone/);
});

function morningWorld(t) {
  const h = world(t);
  h.settings.set('unattended', { morningAt: '10:00' });
  h.projects = [{ id: 'p', name: 'Fernwood Shop', root: '/fern' }];
  return h;
}

const schedule = (more) => ({ id: 'sch', name: 'Nightly', lastRunAt: null, lastSessionId: null, ...more });

test('the morning summary is one notification a day, at its time, of what happened since the one before', async (t) => {
  const h = morningWorld(t);
  h.schedules = [schedule({ lastRunAt: new Date(NOW - HOUR).toISOString(), lastSessionId: 'run' }), schedule({ id: 'two', name: 'Quiet', lastRunAt: 'never', lastSessionId: 7 })];
  new FactoryStore(h.db).saveJob({ projectId: 'p', id: 'j', seq: 1, stage: 'merged', item: { title: 'Fix', source: 'todo', id: '1' }, updatedAt: new Date(NOW - HOUR).toISOString() });
  h.db.exec('CREATE TABLE IF NOT EXISTS schedule_skips (scheduleId TEXT, at TEXT, text TEXT, times INTEGER NOT NULL DEFAULT 1, held INTEGER NOT NULL DEFAULT 0)');
  h.db.prepare("INSERT INTO schedule_skips (scheduleId, at, text, held) VALUES ('two', ?, 'quota', 1)").run(new Date(NOW - HOUR).toISOString());
  // A check with no news is not a task that could not start.
  h.db.prepare("INSERT INTO schedule_skips (scheduleId, at, text) VALUES ('sch', ?, 'nothing new')").run(new Date(NOW - HOUR).toISOString());
  h.db.prepare("INSERT INTO agent_night_items (id, batchId, projectId, source, text, entryId, profileId, startAt, until, parallel, status, endedAt) VALUES ('n', 'b', 'p', 'todo', 'Tidy', 'e', 'a', 0, 1, 1, 'review', ?)").run(NOW - HOUR);
  await h.tick(() => h.notices.length);
  await h.tick();
  assert.deepEqual(said(h), [['', '2 done, 1 stopped, 1 to review']]);
  // The list behind the click covers what the notification counted.
  const rows = await h.invoke('get-morning-summary');
  assert.deepEqual(
    rows.map((row) => row.text),
    ['A deleted agent: Tidy (no branch)', 'Scheduled task “Nightly” started', 'Scheduled task “Quiet” did not start: quota', 'Factory: Fix'],
  );
});

test('a morning with nothing to say sends nothing, and the next one starts from it', async (t) => {
  const h = morningWorld(t);
  h.schedules = undefined;
  await h.tick(() => h.settings.has('unattendedMorning'));
  assert.deepEqual(h.notices, []);
  const first = h.settings.get('unattendedMorning').at;
  t.mock.timers.setTime(first + 24 * HOUR);
  await h.tick(() => h.settings.get('unattendedMorning').at > first);
  assert.equal(h.settings.get('unattendedMorning').since, first);
});

test('with no summary yet, the list begins a day ago', async (t) => {
  const h = world(t);
  h.schedules = [schedule({ lastRunAt: new Date(NOW - 25 * HOUR).toISOString() }), schedule({ id: 'b', name: 'Recent', lastRunAt: new Date(NOW - 23 * HOUR).toISOString() })];
  const rows = await h.invoke('get-morning-summary');
  assert.deepEqual(
    rows.map((row) => row.text),
    ['Scheduled task “Recent” started'],
  );
});

test('a look that fails is logged, and the quit stops the looking', async (t) => {
  const h = world(t);
  h.db.exec('DROP TABLE agent_waits');
  await h.tick(() => h.errors.length);
  assert.equal(h.errors[0][0], '[unattended] a look failed');
  h.quit();
  t.mock.timers.tick(10 * TICK_MS);
  await h.settle();
  assert.equal(h.errors.length, 1);
  assert.deepEqual(outside.removed, []);
});

test('a session given a squad keeps who launched it', async (t) => {
  const h = world(t);
  running(h);
  h.meta.s = { launchedBy: 'owner-id' };
  waiting(h, done);
  await h.tick(() => h.typed.length);
  assert.equal(h.meta.s.launchedBy, 'owner-id');
});

test('the summary names the agent of a handed over task', async (t) => {
  const h = world(t);
  h.profiles.a = { id: 'a', name: 'Fixer' };
  h.db.prepare("INSERT INTO agent_night_items (id, batchId, projectId, source, text, entryId, profileId, startAt, until, parallel, status, branch, endedAt) VALUES ('n', 'b', 'p', 'todo', 'Tidy', 'e', 'a', 0, 1, 1, 'review', 'night/tidy', ?)").run(NOW);
  const [row] = await h.invoke('get-morning-summary');
  assert.equal(row.text, 'Fixer: Tidy (night/tidy)');
});

test('a wait for a session that awaits something itself goes on until that one is done', async (t) => {
  const h = world(t);
  running(h);
  running(h, 'other', { _awaiting: { since: NOW, until: NOW + 3_600_000, for: [] } });
  waiting(h, { kind: 'session', sessionId: 'other' });
  await h.tick();
  assert.deepEqual([h.typed, left(h)], [[], 1]);
  assert.deepEqual(
    h.awaited().map(({ sessionId }) => sessionId),
    ['s'],
    'and the module that says who awaits reads these rows',
  );
  delete h.active.get('other')._awaiting;
  await h.tick(() => h.typed.length);
  assert.equal(left(h), 0);
});
