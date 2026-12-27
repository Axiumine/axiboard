// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/schedule-runner.ts that test/schedule-runner-characterization.test.js leaves out: the cached
// folder-to-project mapping of the database, a schedule file that cannot be read (said in the log), and a projects folder
// that cannot be read.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// The folder of the projects is fixed when the module loads: a temporary home from the start.
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sched-cov-')));
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
process.env.HOME = home;
process.env.USERPROFILE = home;
after(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

// The database is a native module: a stand-in that has the cached folders, put where the module will look for it.
const dbFile = srcPaths.file('db');
const projectPath = path.join(home, 'work', 'demo');
require.cache[dbFile] = {
  id: dbFile,
  filename: dbFile,
  loaded: true,
  children: [],
  paths: [],
  exports: {
    getAllFolderMeta: () =>
      new Map([
        ['-work-demo', { projectPath }],
        ['-no-path', {}],
        ['-null-row', null],
      ]),
  },
};
const runner = require(srcPaths.file('schedule-runner'));
after(() => {
  delete require.cache[dbFile];
});

const projects = path.join(home, '.claude', 'projects');

test('the database says where a project is, so its transcripts are not read; a schedule that cannot be read is said in the log', () => {
  const commands = path.join(projectPath, '.claude', 'commands');
  fs.mkdirSync(commands, { recursive: true });
  fs.writeFileSync(path.join(commands, 'schedule-daily.md'), '---\nname: Daily\ncron: 0 9 * * *\n---\nRun it.\n');
  fs.mkdirSync(path.join(commands, 'schedule-folder.md'));
  fs.mkdirSync(path.join(projects, '-work-demo'), { recursive: true });
  fs.mkdirSync(path.join(projects, '-no-path'), { recursive: true });
  const warnings = [];
  const found = runner.scanSchedules({ warn: (...args) => warnings.push(args.map(String).join(' ')), error() {} });
  assert.deepEqual(
    found.map((schedule) => [schedule.file, schedule.projectPath, schedule.folder]),
    [['schedule-daily.md', projectPath, '-work-demo']],
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /\[schedule] Failed to parse schedule-folder\.md:.*EISDIR/);
  // Without a log the same scan says nothing and gives the same schedules.
  assert.equal(runner.scanSchedules().length, 1);
  assert.equal(runner.scanSchedules(null).length, 1);
});

test('a project with no commands folder, a commands folder that cannot be read, or a transcript folder that cannot be listed gives no schedule and stops no other', (t) => {
  const withCwd = (folder, cwd) => {
    fs.mkdirSync(path.join(projects, folder), { recursive: true });
    fs.writeFileSync(path.join(projects, folder, 's.jsonl'), `${JSON.stringify({ type: 'summary' })}\n${JSON.stringify({ cwd })}\n`);
  };
  const bare = path.join(home, 'work', 'bare');
  const broken = path.join(home, 'work', 'broken');
  fs.mkdirSync(bare, { recursive: true });
  fs.mkdirSync(path.join(broken, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(broken, '.claude', 'commands'), 'a file where the folder should be');
  withCwd('-work-bare', bare);
  withCwd('-work-broken', broken);
  fs.mkdirSync(path.join(projects, '-work-locked'), { recursive: true });
  const list = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (dir, ...rest) => {
    if (String(dir).endsWith('-work-locked')) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return list.call(fs, dir, ...rest);
  });
  const warnings = [];
  const found = runner.scanSchedules({ warn: (...args) => warnings.push(args.join(' ')), error() {} });
  assert.deepEqual(
    found.map((schedule) => schedule.folder),
    ['-work-demo'],
  );
  assert.equal(warnings.length, 1, 'only the folder named schedule-folder.md of the first test is said');
});

test('a projects folder that cannot be read is said in the log, and no schedule comes of it', () => {
  fs.rmSync(projects, { recursive: true, force: true });
  fs.writeFileSync(projects, 'a file where the folder should be');
  const errors = [];
  assert.deepEqual(runner.scanSchedules({ warn() {}, error: (...args) => errors.push(args.map(String).join(' ')) }), []);
  assert.match(errors[0], /\[schedule] Error scanning schedules:.*ENOTDIR/);
  assert.deepEqual(runner.scanSchedules(), []);
});
