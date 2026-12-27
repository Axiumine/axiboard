// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which transcripts are to be read and whose they are (src/main/activity/sources.ts),
// which project a session is in (ownership.ts) and where a folder really is
// (src/main/real-path.ts).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const sources = require(paths.file('src/main/activity/sources'));
const { createOwnership } = require(paths.file('src/main/activity/ownership'));
const { isInside, realOrResolved } = require(paths.file('src/main/real-path'));

let dir;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-sources-')));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const write = (file, text = '{}\n') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

const row = (extra = {}) => ({ sessionId: 's1', folder: 'f', projectPath: '/Users/demo/app', runtime: 'claude', sessionFile: null, aiTitle: null, summary: null, ...extra });

test('a stamp says what a file is now, and nothing for a file that is not there', () => {
  const file = write(path.join(dir, 'a.jsonl'), 'abc');
  const { stamp, changedAt } = sources.stampOf(file);
  assert.equal(stamp, `${sources.READ_AS}:3:${changedAt}`);
  assert.equal(changedAt, fs.statSync(file).mtimeMs);
  assert.equal(sources.stampOf(path.join(dir, 'missing')), null);
});

test('the facts of a session: its CLI, where it ran and its best title', () => {
  assert.deepEqual(sources.factsOf(row({ aiTitle: 'AI', summary: 'S' })), { sessionId: 's1', cli: 'claude', projectPath: '/Users/demo/app', title: 'AI' });
  assert.equal(sources.factsOf(row({ summary: 'S' })).title, 'S');
  assert.equal(sources.factsOf(row()).title, null);
  assert.equal(sources.factsOf(row({ runtime: null })).cli, 'claude');
  assert.equal(sources.factsOf(row({ runtime: 'codex' })).cli, 'codex');
});

test('a Claude session has its own transcript and those of its subagents, also in a folder of a workflow', () => {
  const main = write(path.join(dir, 'proj', 's1.jsonl'));
  const agentA = write(path.join(dir, 'proj', 's1', 'subagents', 'agent-aaa.jsonl'));
  const agentB = write(path.join(dir, 'proj', 's1', 'subagents', 'workflows', 'wf1', 'agent-bbb.jsonl'));
  write(path.join(dir, 'proj', 's1', 'subagents', 'notes.txt'));
  const harness = { id: 'claude', transcriptPath: () => main };
  const found = sources.sourcesOf(row(), harness);
  assert.deepEqual(
    found.map(({ path: file, agent }) => [file, agent]).sort(),
    [
      [main, null],
      [agentA, 'aaa'],
      [agentB, 'bbb'],
    ].sort(),
  );
  assert.ok(found.every(({ facts, stamp }) => facts.sessionId === 's1' && stamp.startsWith(`${sources.READ_AS}:`)));
});

test('a Claude session with no subagents, or no transcript any more, has what there is', () => {
  const main = write(path.join(dir, 'proj', 's1.jsonl'));
  assert.deepEqual(
    sources.sourcesOf(row(), { id: 'claude', transcriptPath: () => main }).map(({ path: file }) => file),
    [main],
  );
  assert.deepEqual(sources.sourcesOf(row(), { id: 'claude', transcriptPath: () => path.join(dir, 'gone.jsonl') }), []);
  assert.deepEqual(sources.sourcesOf(row(), { id: 'claude', transcriptPath: () => null }), []);
});

test('a Codex session is its rollout alone', () => {
  const rollout = write(path.join(dir, 'rollout.jsonl'));
  const found = sources.sourcesOf(row({ runtime: 'codex' }), { id: 'codex', transcriptPath: () => rollout });
  assert.deepEqual(
    found.map(({ path: file, agent }) => [file, agent]),
    [[rollout, null]],
  );
  assert.equal(found[0].facts.cli, 'codex');
});

test('an OpenCode session and its children are read from the database, each with its stamp', () => {
  const harness = {
    id: 'opencode',
    sessionStamp: ({ sessionId }) => `stamp-of-${sessionId}`,
    childSessionIds: (id) => (id === 's1' ? ['c1', 'c2'] : []),
  };
  const found = sources.sourcesOf(row({ runtime: 'opencode' }), harness);
  assert.deepEqual(
    found.map(({ path: file, stamp, agent }) => [file, stamp, agent]),
    [
      ['opencode:s1', `${sources.READ_AS}:stamp-of-s1`, null],
      ['opencode:c1', `${sources.READ_AS}:stamp-of-c1`, 'c1'],
      ['opencode:c2', `${sources.READ_AS}:stamp-of-c2`, 'c2'],
    ],
  );
  assert.equal(sources.OPENCODE, 'opencode:');
  const noStamp = sources.sourcesOf(row({ runtime: 'opencode' }), { id: 'opencode', childSessionIds: () => [] });
  assert.equal(noStamp[0].stamp, `${sources.READ_AS}:`);
});

test('the thread that started a Codex subagent is on the first line of its rollout', () => {
  const sub = write(path.join(dir, 'sub.jsonl'), `${JSON.stringify({ type: 'session_meta', payload: { parent_thread_id: 'thread-1' } })}\n{"second":"line"}\n`);
  assert.equal(sources.codexParent(sub), 'thread-1');
  assert.equal(sources.codexParent(write(path.join(dir, 'own.jsonl'), '{"type":"session_meta","payload":{}}\n')), null);
  assert.equal(sources.codexParent(write(path.join(dir, 'junk.jsonl'), 'not json\n')), null);
  assert.equal(sources.codexParent(write(path.join(dir, 'empty.jsonl'), '')), null);
  assert.equal(sources.codexParent(path.join(dir, 'missing.jsonl')), null);
});

test('a session is in the project it was filed under, or else in the one whose folder it runs in', () => {
  const app = path.join(dir, 'app');
  const shop = path.join(dir, 'shop');
  fs.mkdirSync(path.join(app, 'src'), { recursive: true });
  fs.mkdirSync(shop);
  const db = {
    listProjects: () => [
      { id: 'p-app', root: app },
      { id: 'p-shop', root: shop },
    ],
    getAllMeta: () =>
      new Map([
        ['filed', { projectId: 'p-shop' }],
        ['gone', { projectId: 'deleted' }],
        ['none', {}],
      ]),
  };
  const ownerOf = createOwnership(db);
  assert.equal(ownerOf('filed', app), 'p-shop');
  assert.equal(ownerOf('gone', path.join(app, 'src')), 'p-app');
  assert.equal(ownerOf('none', path.join(shop, 'removed', 'worktree')), 'p-shop');
  assert.equal(ownerOf('x', path.join(app, 'src')), 'p-app');
  assert.equal(ownerOf('y', path.join(app, 'src')), 'p-app');
  assert.equal(ownerOf('x', path.join(dir, 'elsewhere')), null);
  assert.equal(ownerOf('x', null), null);
  assert.equal(ownerOf('x', undefined), null);
  assert.equal(ownerOf('x', ''), null);
});

test('a folder is looked up once for the question it was made for', () => {
  const app = path.join(dir, 'app');
  fs.mkdirSync(app);
  let projects = 0;
  const ownerOf = createOwnership({
    listProjects: () => {
      projects++;
      return [{ id: 'p', root: app }];
    },
    getAllMeta: () => new Map(),
  });
  assert.equal(ownerOf('a', app), 'p');
  assert.equal(ownerOf('b', app), 'p');
  assert.equal(projects, 1);
});

test('a folder is where it really is, also when it is not there any more or comes through a link', () => {
  const real = path.join(dir, 'real');
  fs.mkdirSync(real);
  const link = path.join(dir, 'link');
  fs.symlinkSync(real, link);
  assert.equal(realOrResolved(link), real);
  assert.equal(realOrResolved(path.join(link, 'removed', 'deep')), path.join(real, 'removed', 'deep'));
  assert.equal(realOrResolved(real), real);
  assert.equal(realOrResolved('/'), '/');
  assert.equal(realOrResolved(`${real}/./x/../`), real);
});

test('a folder is where it was asked for when even the root cannot be resolved', () => {
  const realpathSync = fs.realpathSync;
  fs.realpathSync = () => {
    throw new Error('no such file');
  };
  try {
    assert.equal(realOrResolved('/a/b/../c'), '/a/c');
  } finally {
    fs.realpathSync = realpathSync;
  }
});

test('a folder is inside another when it is it or comes under it', () => {
  assert.equal(isInside('/a/b', '/a/b'), true);
  assert.equal(isInside('/a/b/c', '/a/b'), true);
  assert.equal(isInside('/a/bc', '/a/b'), false);
  assert.equal(isInside('/a', '/a/b'), false);
  assert.equal(isInside('/a/b/c', '/a/b/'), true);
  assert.equal(isInside('/a/b', '/'), true);
  assert.equal(isInside('/x', '/'), true);
});
