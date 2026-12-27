// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of session-cache-gaps.test.js.

const fs = require('fs');
const path = require('path');
const { transcript, makeDb, ROWS, ALL_META, HIDDEN, start, projectsDir, activeSessions, buildProjectsFromCache, sessionsOf, indexFoldersInWorker, patch, claude, reconcileCacheFromFilesystem, harnesses } = require('./helpers/session-cache-gaps-world');
const test = require('node:test');
const assert = require('node:assert/strict');

test('buildProjectsFromCache names a session still starting from what the CLI and the user gave, and shows the archived ones when asked', (t) => {
  const { db } = makeDb({ cached: ROWS, meta: ALL_META, global: { hiddenProjects: [HIDDEN] } });
  start(projectsDir(t), { db }, { activeSessions: activeSessions() });
  const projects = buildProjectsFromCache(true);
  assert.equal(
    sessionsOf(projects, '/work/alpha').some((session) => session.sessionId === 's3'),
    true,
  );
  assert.deepEqual(
    sessionsOf(projects, '/work/eta').map((session) => [session.sessionId, session.archived]),
    [['live4', 1]],
  );
  const [cli] = sessionsOf(projects, '/work/zeta');
  assert.deepEqual([cli.sessionId, cli.summary, cli.runtime, cli.aiTitle, cli.projectId, cli.trackId], ['live5', 'New session', 'claude', 'CLI title', 'meta-project', 'meta-track']);
  const [codex] = sessionsOf(projects, '/work/theta');
  assert.deepEqual([codex.runtime, codex.aiTitle, codex.projectId, codex.trackId], ['codex', null, 'sp', 'st']);
  const [shell] = sessionsOf(projects, '/work/epsilon');
  assert.deepEqual([shell.type, shell.projectId, shell.trackId, shell.formerTrackName], ['terminal', 'tp', 'tt', 'tf']);
});

test('buildProjectsFromCache puts the projects with sessions first, the newest first, and the empty ones last', (t) => {
  const rows = [
    { sessionId: 'a', projectPath: '/work/older', modified: '2026-01-01T00:00:00.000Z' },
    { sessionId: 'b', projectPath: '/work/newer', modified: '2026-03-01T00:00:00.000Z' },
  ].map((row) => ({ summary: 's', firstPrompt: 'p', created: row.modified, messageCount: 1, ...row }));
  const dir = projectsDir(t);
  for (const name of ['one', 'two', 'three']) fs.mkdirSync(path.join(dir, name));
  const folderMeta = new Map([
    ['one', { projectPath: '/work/empty-one' }],
    ['two', { projectPath: '/work/empty-two' }],
    ['three', { projectPath: '/work/empty-three' }],
  ]);
  const { db } = makeDb({ cached: rows, folderMeta });
  start(dir, { db });
  const order = buildProjectsFromCache().map((project) => project.projectPath);
  assert.deepEqual(order.slice(0, 2), ['/work/newer', '/work/older']);
  assert.deepEqual(order.slice(2).sort(), ['/work/empty-one', '/work/empty-three', '/work/empty-two']);
  const nothing = makeDb({ cached: [] });
  start(dir, nothing);
  assert.deepEqual(buildProjectsFromCache(), []);
});

// --- The folders the indexing worker reads ---

const sessionFiles = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`proj/s${i}.jsonl`, transcript('/work/proj', '2026-06-01T00:00:00.000Z')]));

test('indexFoldersInWorker reads a folder in batches, rests between them, and says which folder it is on', async (t) => {
  const dir = projectsDir(t, { ...sessionFiles(9), 'proj/blank.jsonl': '' });
  const { db, rows } = makeDb();
  start(dir, { db });
  const said = [];
  const result = await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0, progress: (info) => said.push(info.text) });
  assert.deepEqual(result, { count: 9, changed: true });
  assert.equal(rows.size, 9);
  assert.deepEqual(said, ['Indexing folders (1/1)…']);
});

test('indexFoldersInWorker gives the sessions the titles their CLI keeps, and none when it keeps none', async (t) => {
  const dir = projectsDir(t, sessionFiles(2));
  const { db, rows } = makeDb();
  start(dir, { db });
  patch(t, claude, { readSessionTitles: () => new Map([['s0', 'Kept title']]) });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.deepEqual([rows.get('s0').aiTitle, rows.get('s1').aiTitle], ['Kept title', null]);
});

test('indexFoldersInWorker tells a folder it cannot index and goes on with the next ones and with the titles', async (t) => {
  const dir = projectsDir(t, { 'bad/a.jsonl': transcript('/work/bad', '2026-06-01T00:00:00.000Z'), ...sessionFiles(1) });
  const { db, rows, calls } = makeDb();
  const { logged } = start(dir, { db });
  const read = claude.readSessionFile;
  let asked = 0;
  const fail = () => {
    throw new Error('unreadable transcript');
  };
  patch(t, claude, {
    available: () => true,
    readSessionFile: (file, ...rest) => (file.includes(`${path.sep}bad${path.sep}`) ? fail() : read(file, ...rest)),
    readSessionTitles: () => new Map([['s0', ++asked === 1 ? 'First' : 'Second']]),
  });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['bad', 'proj'], pauseMs: 0 }), { count: 1, changed: true });
  assert.deepEqual([...rows.keys()], ['s0'], 'the folder after the bad one is indexed');
  assert.equal(logged.filter((line) => line.includes('Error indexing folder bad') && line.includes('unreadable transcript')).length, 1);
  assert.deepEqual(calls.titles, [['s0', 'Second']], 'the titles are refreshed at the end of the pass');
});

test('indexFoldersInWorker leaves a folder to be read again when a transcript grew meanwhile, from where it was', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const folderMeta = new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: 42 }]]);
  const { db, calls } = makeDb({ folderMeta });
  start(dir, { db });
  patch(t, claude, { sessionStamp: () => 'a later stamp' });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(calls.folderMeta.at(-1)[2], 42);
  const fresh = makeDb();
  start(dir, fresh);
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(fresh.calls.folderMeta.at(-1)[2], 0, 'a folder never indexed starts from 0');
});

test('indexFoldersInWorker counts a folder without a project and a session that left as a change, and skips what is up to date', async (t) => {
  const dir = projectsDir(t, { 'noproject/empty.jsonl': '', ...sessionFiles(1) });
  const stat = fs.statSync(path.join(dir, 'proj'));
  const { db, rows } = makeDb({ folderMeta: new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: stat.mtimeMs + 10000 }]]) });
  rows.set('left', { sessionId: 'left', folder: 'noproject', fileMtime: 'x' });
  start(dir, { db });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['noproject'], pauseMs: 0 }), { count: 0, changed: true });
  const upToDate = await indexFoldersInWorker({ pauseMs: 0 });
  assert.equal(upToDate.count, 0, 'proj is as it was indexed');
  rows.set('gone', { sessionId: 'gone', folder: 'proj', fileMtime: 'x' });
  assert.equal((await indexFoldersInWorker({ folders: ['proj'], force: true, pauseMs: 0 })).changed, true);
  assert.equal(rows.has('gone'), false);
});

test('indexFoldersInWorker logs what stopped a folder, and ends the pass with what it did write', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const { db } = makeDb({
    db: {
      upsertCachedSessions() {
        throw new Error('database is locked');
      },
    },
  });
  const { logged } = start(dir, { db });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 }), { count: 0, changed: false });
  assert.ok(logged.some((line) => line.includes('Error indexing folder') && line.includes('database is locked')));
});

test('indexFoldersInWorker reads a session without text, and does not take a transcript that was removed meanwhile for read to its end', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const { db, rows, calls } = makeDb({ folderMeta: new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: 9 }]]) });
  start(dir, { db });
  const read = claude.readSessionFile;
  patch(t, claude, {
    readSessionFile: (file, ...rest) => {
      const session = read(file, ...rest);
      fs.rmSync(file);
      return { ...session, textContent: undefined };
    },
  });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(rows.size, 1);
  assert.equal(calls.folderMeta.at(-1)[2], 9, 'its folder is read again');
});

test('indexFoldersInWorker counts the titles that changed in the CLIs that are there, and none in one switched off', async (t) => {
  const cached = [{ sessionId: 's0', runtime: 'claude', aiTitle: 'Old', summary: 'Zero' }];
  patch(t, claude, { available: () => true, readSessionTitles: () => new Map([['s0', 'New']]) });
  const there = makeDb({ cached });
  start(projectsDir(t), there);
  assert.deepEqual(await indexFoldersInWorker({ folders: [], pauseMs: 0 }), { count: 0, changed: true });
  assert.deepEqual(there.calls.titles, [['s0', 'New']]);
  const off = makeDb({ cached, global: { disabledHarnesses: ['claude'] } });
  start(projectsDir(t), off);
  assert.deepEqual(await indexFoldersInWorker({ folders: [], pauseMs: 0 }), { count: 0, changed: false });
});

// --- The pass over every folder ---

test('reconcileCacheFromFilesystem goes on past a folder it cannot read and one it cannot write', (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  fs.mkdirSync(path.join(dir, 'bad'));
  const errors = t.mock.method(console, 'error', () => {});
  const folderStamp = (folder) => {
    if (folder === 'bad') throw new Error('unreadable');
    return 1;
  };
  patch(t, claude, { folderStamp });
  const folderMeta = new Map([['bad', { projectPath: '/work/bad', indexMtimeMs: 1 }]]);
  const { db } = makeDb({
    folderMeta,
    db: {
      upsertCachedSessions() {
        throw new Error('disk full');
      },
    },
  });
  start(dir, { db });
  assert.equal(reconcileCacheFromFilesystem(), null);
  assert.deepEqual(
    errors.mock.calls.map((call) => [call.arguments[1], String(call.arguments[2])]),
    [
      ['bad', 'Error: unreadable'],
      ['proj', 'Error: disk full'],
    ],
  );
});

test('the folders of a CLI that cannot list them are left out of the pass, and the others are listed', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const opencode = harnesses.getHarness('opencode');
  patch(t, opencode, {
    available: () => true,
    listFolders: () => {
      throw new Error('no database');
    },
    readSessionTitles: () => null,
  });
  const { db, rows } = makeDb();
  start(dir, { db });
  assert.equal((await indexFoldersInWorker({ pauseMs: 0 })).count, 1);
  assert.deepEqual([...rows.keys()], ['s0']);
});
