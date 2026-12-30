// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's reader of Mercurial (src/main/overview/readers/hg.ts, hg-read.ts) and the days of its changesets. On real
// repositories where hg is installed; everywhere, with the answers of hg written down.
const { mock, test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const fixtures = require('../testing/hg-fixtures');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { createCounter, hgDays } = main('overview/commit-days');
const { MERCURIAL_MISSING, readHgState, toldByHg } = main('overview/hg-read');
const { daysReader } = main('overview/readers/git');
const { hgReader } = main('overview/readers/hg');
const { SourceError } = main('overview/reading');
const { startTimeLimit } = main('overview/time-limit');

const within = (work) => work();
const NOW = Date.UTC(2026, 11, 24, 12);
const { skip } = fixtures;

/** The tools of a reader over one repository. */
const toolsOf = (dir, watched = []) => ({
  now: () => NOW,
  last: null,
  maxAge: 0,
  soFar() {},
  ask: async () => null,
  sessionIds: () => new Set(),
  watch: async (by, folder) => {
    watched.push([by, folder]);
  },
  repos: async (service) => (service === 'hg' ? [{ key: dir, name: path.basename(dir), path: dir }] : []),
});
const project = { id: 'p1', root: '/work/p1', folders: [] };

test('a repository of Mercurial: its branch, what is changed, the conflicts and the last changesets', { skip }, async (t) => {
  const repo = fixtures.makeRepo(t, { 'f.txt': '1\n', 'o.txt': 'o\n' });
  const watched = [];
  const read = async () => (await hgReader.read(project, toolsOf(repo, watched))).value.parts[0];
  const {
    items: [clean],
    failed,
  } = await read();
  assert.equal(failed, undefined);
  assert.deepEqual([clean.branch, clean.changed, clean.conflicts, clean.hasMore, clean.changesets.length], ['default', 0, 0, false, 1]);
  assert.deepEqual([clean.changesets[0].subject, clean.changesets[0].author], ['init', 'Test']);
  assert.match(clean.changesets[0].hash, /^[0-9a-f]{40}$/);
  assert.deepEqual(watched, [['hg', repo]]);
  fixtures.write(repo, { 'f.txt': '2\n', 'new.txt': 'x\n' });
  fixtures.hg(repo, ['branch', 'stable']);
  assert.deepEqual([(await read()).items[0].changed, (await read()).items[0].branch], [2, 'stable']);
  fixtures.hg(repo, ['bookmark', 'mine']);
  for (let i = 0; i < 20; i += 1) fixtures.commit(repo, `c${i}`, { 'f.txt': `${i}\n` });
  const {
    items: [many],
  } = await read();
  assert.deepEqual([many.branch, many.changesets.length, many.hasMore, many.changesets[0].subject], ['mine', 20, true, 'c19'], 'the bookmark that is active before the branch');
  const merging = await hgReader.read(project, toolsOf(fixtures.mergingRepo(t)));
  assert.equal(merging.value.parts[0].items[0].conflicts, 1);
});

test('the changesets of each day', { skip }, async (t) => {
  const repo = fixtures.makeRepo(t, {});
  for (const [day, text] of [
    ['2024-01-01', 'a'],
    ['2026-12-22', 'b'],
    ['2026-12-23', 'c'],
    ['2026-12-23', 'd'],
  ]) {
    fixtures.write(repo, { 'f.txt': text });
    fixtures.hg(repo, ['commit', '--addremove', '-m', text, '--date', `${day} 10:00 UTC`]);
  }
  const { value } = await daysReader.read(project, toolsOf(repo));
  assert.deepEqual(
    [value.parts[0].total, value.parts[0].items],
    [
      3,
      [
        { day: '2026-12-22', count: 1 },
        { day: '2026-12-23', count: 2 },
      ],
    ],
  );
});

/** hg with its answers written down, by the command. */
function fakeHg(t, answers) {
  const { execFile } = cp;
  const asked = [];
  mock.method(cp, 'execFile', (file, args, options, done) => {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed ending of a program's path, with nothing repeated
    if (!/hg(\.exe)?$/.test(file)) return execFile(file, args, options, done);
    const command = args.find((arg) => !arg.startsWith('-'));
    asked.push([command, options.timeout]);
    const answer = answers[command];
    setImmediate(() => (answer instanceof Error ? done(answer, '', answer.message) : done(null, answer ?? '', '')));
    return { stdin: { end() {} } };
  });
  t.after(() => mock.restoreAll());
  return asked;
}

/** A folder that Mercurial would take for a repository, with a program of the name on the PATH. */
function plainRepo(t, kept = {}) {
  const dir = fixtures.tempDir(t);
  const bin = fixtures.tempDir(t);
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'hg.exe' : 'hg'), '', { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  t.after(() => {
    process.env.PATH = before;
  });
  fixtures.write(dir, { '.hg/requires': '', ...Object.fromEntries(Object.entries(kept).map(([name, text]) => [`.hg/${name}`, text])) });
  return dir;
}

test('the answers of Mercurial, with no program to start', async (t) => {
  const row = (at, user) => JSON.stringify({ node: 'n', user, at: `${at} -3600`, subject: 's' });
  const asked = fakeHg(t, { status: 'M a.txt\0? b.txt\0', resolve: 'U a.txt\0', log: `${row(5, 'Ann <a@example.com>')}\n${row(4, 'bob')}\n` });
  const repo = plainRepo(t, { branch: 'stable\n' });
  const state = await readHgState(path.join(repo), within);
  assert.deepEqual(state, {
    branch: 'stable',
    changed: 2,
    conflicts: 1,
    hasMore: false,
    changesets: [
      { hash: 'n', subject: 's', author: 'Ann', at: 5000 },
      { hash: 'n', subject: 's', author: 'bob', at: 4000 },
    ],
  });
  assert.ok(
    asked.every(([, limit]) => limit === 15_000),
    'each with a limit of time',
  );
  assert.equal((await readHgState(plainRepo(t, { 'bookmarks.current': '\n' }), within)).branch, 'default');
  assert.equal((await readHgState(fixtures.tempDir(t), within)).branch, 'default', 'a folder in no repository, that Mercurial answers for all the same');
});

test('what Mercurial keeps of the branch is not read out of the folder', { skip: process.platform === 'win32' && 'needs links' }, async (t) => {
  fakeHg(t, {});
  const repo = plainRepo(t);
  const other = fixtures.tempDir(t);
  fixtures.write(other, { secret: 'a secret\n' });
  fs.symlinkSync(path.join(other, 'secret'), path.join(repo, '.hg', 'bookmarks.current'));
  fs.symlinkSync(path.join(other, 'missing'), path.join(repo, '.hg', 'branch'));
  assert.equal((await readHgState(repo, within)).branch, 'default');
});

test('the days of Mercurial from its answer, and nothing when the time is over', async (t) => {
  fakeHg(t, { log: `n1 ${Date.UTC(2026, 11, 23, 10) / 1000} 0\nn1 ${Date.UTC(2026, 11, 23, 10) / 1000} 0\n\nn2 ${Date.UTC(2026, 11, 22, 10) / 1000} -3600\n` });
  const repo = plainRepo(t);
  assert.deepEqual(await hgDays(repo, createCounter(NOW), within), {
    items: [
      { day: '2026-12-22', count: 1 },
      { day: '2026-12-23', count: 1 },
    ],
    total: 2,
  });
  const limit = startTimeLimit(60_000, 'late');
  limit.end();
  await assert.rejects(hgDays(repo, createCounter(NOW), limit.within), { message: 'late' });
});

test('a computer without Mercurial says so, and any other failure in its own words', async (t) => {
  const missing = Object.assign(new Error('x'), { code: 'hg-missing' });
  await assert.rejects(
    toldByHg(async () => {
      throw missing;
    }),
    (error) => error instanceof SourceError && error.message === MERCURIAL_MISSING && error.code === 'hg-missing',
  );
  await assert.rejects(
    toldByHg(async () => {
      throw new Error('abort');
    }),
    { name: 'SourceError', message: 'abort' },
  );
  assert.equal(await toldByHg(async () => 1), 1);
  fakeHg(t, { status: Object.assign(new Error('repository is locked'), { code: 255 }) });
  await assert.rejects(hgReader.read(project, toolsOf(plainRepo(t))), { message: 'repository is locked' });
});

test('hg that is on this computer in none of the places it is looked for in', async (t) => {
  const repo = plainRepo(t);
  const { existsSync } = fs;
  t.mock.method(fs, 'existsSync', (file) => !/hg(\.exe)?$/.test(file) && existsSync(file));
  assert.deepEqual(await hgReader.read(project, toolsOf(repo)), { missing: MERCURIAL_MISSING, isSignedOut: true });
});
