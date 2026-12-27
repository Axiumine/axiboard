// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which pull requests a session is linked to: from its transcript, read as it grows and once for those of before, and from the user (session-pull-requests.ts).
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { SessionPullRequests, keepingPullRequests, pullRequestAt } = require(srcPaths.file('src/main/session-pull-requests'));
const { findPullRequests } = require(srcPaths.file('src/main/maintenance/find-pull-requests'));
const { maintain } = require(srcPaths.file('src/main/maintenance/jobs'));
const claude = require(srcPaths.file('src/main/harnesses/claude'));

const url = (number) => `https://github.com/o/shop/pull/${number}`;
const READ = { state: 'OPEN', title: 'Fix the cart', isDraft: false, review: null, checks: 'SUCCESS' };
let database;
let links;
beforeEach(() => {
  database = memoryDatabase();
  database.exec(`CREATE TABLE session_cache (sessionId TEXT PRIMARY KEY, modified TEXT, sessionFile TEXT, runtime TEXT);
    CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, archived INTEGER DEFAULT 0);`);
  links = new SessionPullRequests(database);
});
const numbers = (id) => (links.all()[id] ?? []).map((pr) => pr.number);

test('an address names a pull request on any of its pages, and nothing else does', () => {
  assert.deepEqual(pullRequestAt(` ${url(7)}/files?w=1 `), { url: url(7), host: 'github.com', owner: 'o', repo: 'shop', number: 7 });
  assert.equal(pullRequestAt(`${url(7)}#issuecomment-1`).url, url(7));
  assert.equal(pullRequestAt('https://git.example.com:8443/o/shop/pull/7').host, 'git.example.com:8443');
  for (const text of ['', '#7', 'https://github.com/pull/7', 'https://github.com/o/%20/pull/7', 'https://github.com/o/shop/pull/', 'http://github.com/o/shop/pull/7', 'https://github.com/o/shop/issues/7', `${url(7)}x`, `${url(7)} and more`]) assert.equal(pullRequestAt(text), null, text);
});

test('the links of a session come in order, with what GitHub said of each', () => {
  links.note('a', [url(2), url(1), 'nonsense', url(2)]);
  links.note('b', [url(1)]);
  links.save(url(1), READ, 500);
  links.save(url(2), { ...READ, isDraft: true, state: 'GONE' }, 500);
  assert.deepEqual(links.all().a, [
    { url: url(2), repo: 'o/shop', number: 2, title: 'Fix the cart', isDraft: true, review: null, checks: 'SUCCESS' },
    { url: url(1), repo: 'o/shop', number: 1, title: 'Fix the cart', isDraft: false, review: null, checks: 'SUCCESS', state: 'OPEN', readAt: 500 },
  ]);
  assert.deepEqual(numbers('b'), [1]);
  // An address of an older version of the app that is no longer read as one.
  database.prepare("INSERT INTO session_pull_requests (sessionId, url, linkedAt) VALUES ('c', 'odd', '')").run();
  assert.equal('c' in links.all(), false);
  assert.deepEqual(
    links.toRead().map((pr) => pr.number),
    [1],
  );
});

test('one the user took away does not come back with the transcript, only by hand', () => {
  links.note('a', [url(1)]);
  links.unlink('a', url(1));
  links.note('a', [url(1)]);
  assert.deepEqual(numbers('a'), []);
  links.link('a', url(1));
  links.link('a', url(1));
  assert.deepEqual(numbers('a'), [1]);
});

test('the links of the sessions of a deleted project go, with the states no other session needs', () => {
  links.note('a', [url(1), url(2)]);
  links.note('b', [url(1)]);
  for (const number of [1, 2]) links.save(url(number), READ, 1);
  links.forget(['a', 'none']);
  assert.deepEqual(
    [
      Object.keys(links.all()),
      database
        .prepare('SELECT url FROM session_pull_request_states')
        .all()
        .map((row) => row.url),
    ],
    [['b'], [url(1)]],
  );
});

test('the links follow a new session to its real id', () => {
  links.link('pending', url(1));
  links.rekey('pending', 'real');
  assert.deepEqual([numbers('pending'), numbers('real')], [[], [1]]);
});

test('what is still to be read: the open and the unknown ones, not of an archived session; those that may come back when asked', () => {
  const insert = database.prepare('INSERT INTO session_cache (sessionId, modified) VALUES (?, ?)');
  insert.run('a', '2026-01-10T10:00:00.000Z');
  insert.run('b', '2026-01-12T10:00:00.000Z');
  database.prepare("INSERT INTO session_meta (sessionId, archived) VALUES ('gone', 1), ('a', 0)").run();
  links.note('a', [url(1), url(2), url(3), url(4), url(5)]);
  links.note('b', [url(1)]);
  links.note('gone', [url(9)]);
  links.note('unlisted', [url(6)]);
  for (const [number, state] of [
    [1, 'OPEN'],
    [2, 'MERGED'],
    [3, 'CLOSED'],
    [4, 'GONE'],
  ])
    links.save(url(number), { ...READ, state }, 7);
  const read = links.toRead();
  assert.deepEqual(read.map(({ number, readAt }) => [number, readAt]).sort(), [
    [1, 7],
    [5, null],
    [6, null],
  ]);
  assert.deepEqual([read[0].number, new Date(read[0].activeAt).toISOString()], [1, '2026-01-12T10:00:00.000Z'], 'the last of the sessions that have it');
  assert.equal(read.find((pr) => pr.number === 6).activeAt, 0);
  assert.deepEqual(
    links
      .toRead({ withClosed: true })
      .map((pr) => pr.number)
      .sort(),
    [1, 3, 4, 5, 6],
  );
});

test('the database of the lists keeps the links of every transcript it is given', () => {
  const saved = [];
  const db = keepingPullRequests({ upsertCachedSessions: (sessions) => saved.push(...sessions), other: 1 }, links);
  db.upsertCachedSessions([{ sessionId: 'a', pullRequests: [url(1), 5] }, { sessionId: 'codex' }]);
  assert.deepEqual([saved.length, db.other, numbers('a'), numbers('codex')], [2, 1, [1], []]);
});

const lines = (...entries) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');
const said = (text) => ({ type: 'user', timestamp: '2026-01-10T10:00:00.000Z', message: { content: text } });
const linked = (number) => ({ type: 'pr-link', sessionId: 's', prNumber: number, prUrl: url(number), prRepository: 'o/shop' });

test('transcripts', async (t) => {
  let dir;
  let file;
  t.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-prs-'));
    file = path.join(dir, 's.jsonl');
  });
  t.afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  await t.test("Claude's reader gives the links of what it read, once each", () => {
    // Longer than what the head hash covers: a transcript that grew is then read from where it was.
    fs.writeFileSync(file, lines(said(`open a pull request ${'x'.repeat(5000)}`), linked(1), linked(1), { type: 'pr-link' }));
    const first = claude.readSessionFile(file, 'f', '/shop');
    assert.deepEqual(first.pullRequests, [url(1)]);
    fs.appendFileSync(file, lines(linked(2)));
    assert.deepEqual(claude.readSessionFile(file, 'f', '/shop', first).pullRequests, [url(2)], 'only what is new');
  });

  await t.test('those of before are read once, by a job of the worker', async () => {
    fs.writeFileSync(file, `${lines(said('hello'), linked(3), linked(3), { type: 'user', note: 'pr-link' }, { type: 'pr-link', prUrl: 5 })}{"type":"pr-link"`);
    const insert = database.prepare('INSERT INTO session_cache (sessionId, sessionFile, runtime) VALUES (?, ?, ?)');
    insert.run('s', file, null);
    insert.run('gone', path.join(dir, 'gone.jsonl'), 'claude');
    insert.run('codex', file, 'codex');
    insert.run('no-file', null, 'claude');
    let rests = 0;
    await findPullRequests(database, async () => {
      rests += 1;
    });
    assert.deepEqual([Object.keys(links.all()), numbers('s'), rests], [['s'], [3], 2]);
    assert.deepEqual(await maintain(database, { kind: 'find-pull-requests' }), { done: true });
  });
});
