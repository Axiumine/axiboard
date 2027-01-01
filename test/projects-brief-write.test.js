// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts: the brief is written whole, and through a link.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const { sha1Hex } = require(srcPaths.file('project-files'));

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

test('the brief is saved in both files, whole, and nothing is left beside them', async (t) => {
  const { root } = start(t);
  const { project } = await projects.createProject({ name: 'Brief' });
  const saved = await projects.saveBrief(project.id, 'My rules');
  assert.equal(saved.ok, true);
  for (const file of ['CLAUDE.md', 'AGENTS.md']) assert.match(fs.readFileSync(path.join(project.root, file), 'utf8'), /My rules/);
  assert.deepEqual(
    names(project.root).filter((name) => /\.tmp$/.test(name)),
    [],
  );
  assert.equal(project.root.startsWith(root), true);
});

test('a brief that an agent wrote since the editor read it is not written over, whichever of the two files was open', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Two writers' });
  const at = (file) => path.join(project.root, file);
  const version = (file) => sha1Hex(fs.readFileSync(at(file)));
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const read = { file, version: version(file) };
    fs.writeFileSync(at(file), 'Written by an agent\n');
    assert.deepEqual(await projects.saveBrief(project.id, 'Mine', read), {
      ok: false,
      code: 'CHANGED',
      error: 'The file changed on the computer',
      version: version(file),
    });
    assert.equal(fs.readFileSync(at(file), 'utf8'), 'Written by an agent\n');
    const saved = await projects.saveBrief(project.id, 'Mine', { file, version: version(file) });
    assert.equal(saved.ok, true);
    assert.equal(saved.version, version(file), 'the next save is held to what is on disk, its folder block included');
    assert.equal((await projects.saveBrief(project.id, 'Mine again', { file, version: saved.version })).ok, true);
  }
});

test('a kept text, which no version was read for, does not write over a brief that is there', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Kept' });
  const file = path.join(project.root, 'CLAUDE.md');
  const before = fs.readFileSync(file, 'utf8');
  assert.equal((await projects.saveBrief(project.id, 'Kept text', { file: 'CLAUDE.md', version: '' })).code, 'CHANGED');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a brief whose file is gone is made again, though a version of it was read', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Gone' });
  fs.rmSync(path.join(project.root, 'CLAUDE.md'));
  assert.equal((await projects.saveBrief(project.id, 'Back', { file: 'CLAUDE.md', version: 'x' })).ok, true);
  assert.match(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), /Back/);
});

test('the brief is written through a link, which stays a link, and the file keeps its mode', posix, async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Linked' });
  fs.rmSync(path.join(project.root, 'CLAUDE.md'));
  fs.symlinkSync('AGENTS.md', path.join(project.root, 'CLAUDE.md'));
  fs.chmodSync(path.join(project.root, 'AGENTS.md'), 0o640);
  const saved = await projects.saveBrief(project.id, 'Shared text');
  assert.equal(saved.ok, true);
  assert.equal(fs.lstatSync(path.join(project.root, 'CLAUDE.md')).isSymbolicLink(), true);
  assert.equal(fs.lstatSync(path.join(project.root, 'AGENTS.md')).isSymbolicLink(), false);
  assert.match(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), /Shared text/);
  assert.equal(fs.statSync(path.join(project.root, 'AGENTS.md')).mode & 0o777, 0o640);
});

test('a brief that cannot be written whole leaves the old one as it was', posix, async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Full disk' });
  const before = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, data, ...rest) => {
    if (String(file).includes('CLAUDE.md')) {
      write.call(fs, file, String(data).slice(0, 4), ...rest);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return write.call(fs, file, data, ...rest);
  });
  const saved = await projects.saveBrief(project.id, 'New rules');
  assert.match(saved.error, /^Could not write the brief: ENOSPC/);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), before);
  assert.deepEqual(
    names(project.root).filter((name) => /\.tmp$/.test(name)),
    [],
  );
});

test('the managed block put back in a brief is written through a link too', posix, async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Synced' });
  fs.rmSync(path.join(project.root, 'CLAUDE.md'));
  fs.symlinkSync('AGENTS.md', path.join(project.root, 'CLAUDE.md'));
  fs.writeFileSync(path.join(project.root, 'AGENTS.md'), 'Only my own text\n');
  await projects.syncProjectBrief(project.id);
  assert.equal(fs.lstatSync(path.join(project.root, 'CLAUDE.md')).isSymbolicLink(), true);
  assert.match(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), /axiboard:managed/);
});
