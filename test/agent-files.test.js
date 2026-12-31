// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a session is told its agent through (src/main/agents/agent-files.ts): private, never outside their folder,
// kept while their session is there and removed after.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { createAgentContextFiles } = require(paths.file('src/main/agents/agent-files.ts'));

function files(t, now) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-agent-files-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'agent-context');
  return { dir, root, store: createAgentContextFiles(() => dir, now), list: () => fs.readdirSync(dir).sort() };
}

const later = () => Date.now() + 11 * 60_000;

test('a file and its folder are for the user alone, and a second write replaces it', (t) => {
  const { dir, store, list } = files(t);
  const file = store.write('s1', 'one');
  store.write('s1', 'two');
  assert.equal(fs.readFileSync(file, 'utf8'), 'two');
  assert.deepEqual(list(), ['s1.md']);
  if (process.platform !== 'win32') assert.deepEqual([fs.statSync(dir).mode & 0o777, fs.statSync(file).mode & 0o777], [0o700, 0o600]);
});

test('an id that could be a path writes nothing', (t) => {
  const { root, store } = files(t);
  for (const id of ['../x', 'a/b', '.hidden', '', 'a'.repeat(201)]) assert.throws(() => store.write(id, 'text'), /not an id of a session/, id);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('a write that fails leaves no part of a file behind', (t) => {
  const { dir, store, list } = files(t);
  fs.mkdirSync(path.join(dir, 's1.md', 'sub'), { recursive: true });
  assert.throws(() => store.write('s1', 'text'));
  assert.deepEqual(list(), ['s1.md']);
});

test('a session that changed id keeps the old file, written again with the new one', (t) => {
  const { dir, store, list } = files(t);
  store.write('old', 'one');
  store.moved('old', 'new');
  assert.equal(fs.readFileSync(path.join(dir, 'old.to'), 'utf8'), 'new');
  store.write('new', 'two');
  assert.equal(fs.readFileSync(path.join(dir, 'old.md'), 'utf8'), 'two');
  assert.deepEqual(list(), ['new.md', 'old.md', 'old.to']);
});

test('a move with no file, or with an id that is not one, writes nothing', (t) => {
  const { store, list } = files(t);
  store.write('s1', 'one');
  store.moved('none', 'new');
  store.moved('../s1', 'new');
  store.moved('s1', '../new');
  assert.deepEqual(list(), ['s1.md']);
});

test('the sweep keeps young files and those of a session that is there, under either id', (t) => {
  const clock = { at: Date.now() };
  const { dir, store, list } = files(t, () => clock.at);
  for (const id of ['kept', 'old', 'gone']) store.write(id, id);
  store.moved('old', 'new');
  fs.writeFileSync(path.join(dir, 'gone.md.part'), 'half written');
  const exists = (id) => id === 'kept' || id === 'new';
  store.sweep(exists);
  assert.deepEqual(list(), ['gone.md', 'gone.md.part', 'kept.md', 'old.md', 'old.to'], 'a start may be under way');
  clock.at = later();
  store.sweep(exists);
  assert.deepEqual(list(), ['kept.md', 'old.md', 'old.to']);
  store.sweep(() => false);
  assert.deepEqual(list(), []);
});

test('a sweep before any agent started does nothing', (t) => {
  const { store, dir } = files(t);
  store.sweep(() => true);
  assert.equal(fs.existsSync(dir), false);
});

test('a marker that cannot be read is not followed', (t) => {
  const { dir, store, list } = files(t, later);
  store.write('old', 'one');
  fs.mkdirSync(path.join(dir, 'broken.to'));
  store.write('new', 'two');
  assert.equal(fs.readFileSync(path.join(dir, 'old.md'), 'utf8'), 'one');
  assert.deepEqual(list(), ['broken.to', 'new.md', 'old.md']);
});
