// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who changed which file (src/main/checks: write-history, file-sessions, conflicts, repositories), from the activity
// index and from the folders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { tempDir } = require('./helpers/checks-repo');
const { activityDb, addSession, addWrite } = require('./helpers/checks-activity');

const { writesOf, writesTo, inCheckout, agentExperience } = require(paths.file('src/main/checks/write-history.ts'));
const { fileSessions } = require(paths.file('src/main/checks/file-sessions.ts'));
const { fileConflicts } = require(paths.file('src/main/checks/conflicts.ts'));
const { repositoryRootOf, repositoriesOf, projectIdOfSession, foldersOfProject } = require(paths.file('src/main/checks/repositories.ts'));

test('the writes of a session are its edits that did not fail, by file, with absolute paths', () => {
  const db = activityDb(memoryDatabase());
  addSession(db, 's1', '/srv/tidewater');
  addWrite(db, 's1', 'src/a.ts', { at: '2026-01-02' });
  addWrite(db, 's1', 'src/a.ts', { at: '2026-01-03', tool: 'Write' });
  addWrite(db, 's1', '/srv/tidewater/b.ts', { at: '2026-01-02', tool: 'MultiEdit' });
  addWrite(db, 's1', 'failed.ts', { state: 'error' });
  addWrite(db, 's1', 'read.ts', { tool: 'Read' });
  addWrite(db, 's1', '', {});
  const found = writesOf(db, ['s1']).sort((a, b) => a.file.localeCompare(b.file));
  assert.deepEqual(found, [
    { sessionId: 's1', file: '/srv/tidewater/b.ts', edits: 1, at: '2026-01-02' },
    { sessionId: 's1', file: '/srv/tidewater/src/a.ts', edits: 2, at: '2026-01-03' },
  ]);
  assert.deepEqual(
    writesOf(db, ['s1'], '2026-01-03').map((one) => one.file),
    ['/srv/tidewater/src/a.ts'],
  );
});

test('a relative path the index has no folder for is read from the folder the caller knows, else left out', () => {
  const db = activityDb(memoryDatabase());
  addWrite(db, 's1', 'src/a.ts');
  addWrite(db, 's1', '/abs/b.ts');
  assert.deepEqual(
    writesOf(db, ['s1']).map((one) => one.file),
    ['/abs/b.ts'],
  );
  assert.deepEqual(
    writesOf(db, ['s1'], '', '/srv/lantern')
      .map((one) => one.file)
      .sort(),
    ['/abs/b.ts', '/srv/lantern/src/a.ts'],
  );
});

test('a file of a worktree is the file of its repository', () => {
  assert.equal(inCheckout('/r/.worktrees/x/src/a.ts'), '/r/src/a.ts');
  assert.equal(inCheckout('/r.worktrees/x/src/a.ts'), '/r/src/a.ts');
  assert.equal(inCheckout('/r/.claude/worktrees/x/src/a.ts'), '/r/src/a.ts');
  assert.equal(inCheckout('C:\\r\\src\\a.ts'), 'C:/r/src/a.ts');
});

test('every write of a file is found from any worktree, not the files that only end alike', () => {
  const db = activityDb(memoryDatabase());
  addSession(db, 'main', '/srv/shop');
  addSession(db, 'tree', '/srv/shop.worktrees/fix');
  addSession(db, 'other', '/srv/api');
  addSession(db, 'windows', '/srv/shop');
  addWrite(db, 'main', '/srv/shop/src/a_%.ts');
  addWrite(db, 'tree', 'src/a_%.ts');
  addWrite(db, 'other', 'src/a_%.ts');
  addWrite(db, 'other', 'src/axx.ts');
  addWrite(db, 'windows', 'src\\a_%.ts');
  assert.deepEqual(
    writesTo(db, '/srv/shop/src/a_%.ts')
      .map((one) => one.sessionId)
      .sort(),
    ['main', 'tree', 'windows'],
  );
  addSession(db, 'root', '/srv/shop');
  addWrite(db, 'root', 'top.md');
  assert.deepEqual(
    writesTo(db, '/srv/shop/top.md').map((one) => one.sessionId),
    ['root'],
  );
});

test('who changed a file: the newest first, with agent, pull requests and whether the session can still be asked', () => {
  const db = activityDb(memoryDatabase());
  for (const id of ['old', 'new']) addSession(db, id, id === 'old' ? '/srv/shop/.worktrees/o' : '/srv/shop');
  addWrite(db, 'old', 'a.ts', { at: '2026-01-05' });
  addWrite(db, 'old', '/srv/shop/.worktrees/o/a.ts', { at: '2026-01-01' });
  addWrite(db, 'old', './a.ts', { at: '2026-01-02' });
  addWrite(db, 'new', 'a.ts', { at: '2026-02-01' });
  const link = db.prepare('INSERT INTO session_pull_requests (sessionId, url, linkedAt, isRemoved) VALUES (?, ?, ?, ?)');
  link.run('new', 'https://example.invalid/2', '2', 0);
  link.run('new', 'https://example.invalid/1', '1', 0);
  link.run('new', 'https://example.invalid/gone', '0', 1);
  const deps = {
    db,
    session: (id) => ({ title: `Title ${id}`, cli: 'claude', isThere: id === 'new' }),
    agent: (id) => (id === 'new' ? { id: 'ag', name: 'Reviewer' } : null),
  };
  assert.deepEqual(fileSessions(deps, '/srv/shop/a.ts'), [
    { sessionId: 'new', title: 'Title new', cli: 'claude', agent: { id: 'ag', name: 'Reviewer' }, edits: 1, at: '2026-02-01', pullRequests: ['https://example.invalid/1', 'https://example.invalid/2'], canAsk: true },
    { sessionId: 'old', title: 'Title old', cli: 'claude', agent: null, edits: 3, at: '2026-01-05', pullRequests: [], canAsk: false },
  ]);
});

test('the experience of an agent is how many of its other sessions changed a file this session changed', () => {
  const db = activityDb(memoryDatabase());
  for (const id of ['me', 'a1', 'a2', 'b1', 'plain']) addSession(db, id, id === 'a2' ? '/srv/shop/.worktrees/w' : '/srv/shop');
  assert.deepEqual(agentExperience(db, 'me'), {});
  addWrite(db, 'me', 'a.ts');
  addWrite(db, 'me', 'b.ts');
  addWrite(db, 'a1', 'a.ts');
  addWrite(db, 'a1', 'b.ts');
  addWrite(db, 'a2', 'b.ts');
  addWrite(db, 'b1', 'c.ts');
  addWrite(db, 'plain', 'a.ts');
  const link = db.prepare("INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, startedAt) VALUES (?, ?, 'n', 1, 'started', 'x')");
  for (const [id, profile] of [
    ['me', 'A'],
    ['a1', 'A'],
    ['a2', 'A'],
    ['b1', 'B'],
  ])
    link.run(id, profile);
  assert.deepEqual(agentExperience(db, 'me'), { A: 2 });
});

const running = (sessionId, more = {}) => ({ sessionId, title: sessionId.toUpperCase(), claims: [], writes: [], ...more });
const wrote = (...files) => files.map((file) => ({ file }));

test('two sessions on one file are each told of the other, a change before a claim', () => {
  const found = fileConflicts([running('a', { writes: wrote('/r/x.ts') }), running('b', { writes: wrote('/r/x.ts'), claims: ['/r/x.ts'] }), running('c', { writes: wrote('/r/y.ts') })]);
  assert.deepEqual(found, {
    a: [{ file: 'x.ts', path: '/r/x.ts', by: 'B', how: 'changed' }],
    b: [{ file: 'x.ts', path: '/r/x.ts', by: 'A', how: 'changed' }],
  });
});

test('a claimed folder takes in the files under it, with either separator, and names the file', () => {
  for (const [folder, file] of [
    ['/r/src/', '/r/src/a.ts'],
    ['C:\\r\\src\\', 'C:\\r\\src\\a.ts'],
  ]) {
    const found = fileConflicts([running('holder', { claims: [folder] }), running('writer', { writes: wrote(file) })]);
    assert.equal(found.holder[0].path, file);
    assert.equal(found.writer[0].path, file);
    assert.equal(found.writer[0].how, 'claimed');
  }
  assert.deepEqual(fileConflicts([running('a', { claims: ['/r/src/'] }), running('b', { writes: wrote('/r/source.ts') })]), {});
});

test('a session is told of twenty shared files at most', () => {
  const files = wrote(...Array.from({ length: 30 }, (_, i) => `/r/f${i}`));
  assert.equal(fileConflicts([running('a', { writes: files }), running('b', { writes: files })]).a.length, 20);
});

test('the repository of a folder is the nearest one above it, and none outside any', () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'a/b'), { recursive: true });
  assert.equal(repositoryRootOf(path.join(root, 'a/b')), root);
  assert.equal(repositoryRootOf(path.join(tempDir(), 'nowhere')), null);
});

test('a session in the folder of its project also looks at the attached repositories; one elsewhere does not', () => {
  const rootOf = (folder) => ({ '/p': null, '/g': '/g', '/g/sub': '/g', '/a': '/a', '/b': '/a', '/none': null })[folder];
  const project = { root: '/p', attached: ['/a', '/b', '/none'] };
  assert.deepEqual(repositoriesOf('/p', project, rootOf), ['/a']);
  assert.deepEqual(repositoriesOf('/g', { root: '/g', attached: ['/a'] }, rootOf), ['/g', '/a']);
  assert.deepEqual(repositoriesOf('/g/sub', project, rootOf), ['/g']);
  assert.deepEqual(repositoriesOf('/none', null, rootOf), []);
  assert.deepEqual(repositoriesOf(tempDir(), null), []);
});

const projects = [
  { id: 'p1', root: '/root' },
  { id: 'p2', root: '/two' },
];
const db = {
  getMeta: (id) => (id === 'saved' ? { projectId: 'p9' } : null),
  getCachedSessionInfo: (id) => ({ inRoot: { projectPath: '/root' }, inAttached: { projectPath: '/extra' }, elsewhere: { projectPath: '/x' }, noFolder: {} })[id] ?? null,
  listProjects: () => projects,
  listProjectFolders: (id) => (id === 'p2' ? [{ path: '/extra' }] : []),
  getProject: (id) => projects.find((one) => one.id === id) ?? null,
};

test('the project of a session is what was saved of it, else the one that has its folder', () => {
  assert.equal(projectIdOfSession(db, 'saved'), 'p9');
  assert.equal(projectIdOfSession(db, 'inRoot'), 'p1');
  assert.equal(projectIdOfSession(db, 'inAttached'), 'p2');
  assert.equal(projectIdOfSession(db, 'elsewhere'), null);
  assert.equal(projectIdOfSession(db, 'noFolder'), null);
  assert.equal(projectIdOfSession(db, 'unknown'), null);
});

test('the folders of a project are its root and what is attached; none for no or a lost project', () => {
  assert.deepEqual(foldersOfProject(db, 'p2'), { root: '/two', attached: ['/extra'] });
  assert.equal(foldersOfProject(db, 'lost'), null);
  assert.equal(foldersOfProject(db, null), null);
});
