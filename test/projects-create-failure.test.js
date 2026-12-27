// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts: a project that cannot be made leaves no folder behind, and the first error is the one told.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

/** The module started on an in-memory database, with a log that keeps what it is told. */
function start(t, { projectsRoot } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-writes-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = projectsRoot ? projectsRoot(base) : base;
  const db = makeFakeDb({ global: { projectsRoot: root } });
  const errors = [];
  projects.init({
    db,
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(base, '.project-icons'),
  });
  return { base, root, db, errors };
}
const names = (dir) => fs.readdirSync(dir).sort();
const posix = { skip: process.platform === 'win32' };

test('a project whose files cannot be written leaves no folder, and no folder above it that it made', posix, async (t) => {
  const { base } = start(t, { projectsRoot: (dir) => path.join(dir, 'made', 'here') });
  fs.writeFileSync(path.join(base, 'mine.txt'), 'there before');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('CLAUDE.md')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return write.call(fs, file, ...rest);
  });
  const answer = await projects.createProject({ name: 'Cut short' });
  assert.match(answer.error, /^Could not create .*: ENOSPC: no space left on device$/);
  assert.deepEqual(
    names(base).filter((name) => name !== '.project-icons'),
    ['mine.txt'],
  );
});

test('the folders that were there before are left as they are when a project cannot be made', posix, async (t) => {
  const { root, db } = start(t);
  fs.writeFileSync(path.join(root, 'neighbour.txt'), 'mine');
  fs.mkdirSync(path.join(root, 'neighbour'));
  db.insertProject = () => {
    throw new Error('database is locked');
  };
  const answer = await projects.createProject({ name: 'No row' });
  assert.equal(answer.error.endsWith(': database is locked'), true);
  assert.deepEqual(names(root), ['neighbour', 'neighbour.txt']);
  assert.deepEqual(db.rows.projects, []);
});

test('a folder that cannot be taken away is logged, and the first error is the one told', posix, async (t) => {
  const { root, errors } = start(t);
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('local.sh')) throw new Error('EIO: i/o error');
    return write.call(fs, file, ...rest);
  });
  t.mock.method(fs, 'rmSync', () => {
    throw new Error('EBUSY: resource busy');
  });
  const answer = await projects.createProject({ name: 'Stuck' });
  t.mock.restoreAll();
  assert.equal(answer.error.endsWith(': EIO: i/o error'), true);
  assert.equal(
    errors.some((line) => line.includes('could not remove') && line.includes('EBUSY')),
    true,
  );
  assert.equal(fs.readdirSync(root).includes('stuck'), true);
});
