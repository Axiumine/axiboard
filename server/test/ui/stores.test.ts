// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface keeps: the JSON file, the preferences and the drafts made of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createDrafts, MOST_DRAFTS } from '../../src/ui/drafts';
import { createKeptFile } from '../../src/ui/kept-file';
import { createPreferences, preference } from '../../src/ui/preferences';
import { createShellStores, flushStores } from '../../src/ui/shell-stores';

function folder(context: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stores-'));
  context.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const stored = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

test('a file that is missing or broken counts as empty', (context) => {
  const file = path.join(folder(context), 'kept.json');
  assert.deepEqual(createKeptFile(file).get(), {});
  for (const broken of ['not json', 'null', '[1]', '3', '']) {
    fs.writeFileSync(file, broken);
    assert.deepEqual(createKeptFile(file).get(), {}, broken);
  }
});

test('a change is written after a pause, for its owner alone, and flush writes only what waits', async (context) => {
  const file = path.join(folder(context), 'server', 'kept.json');
  const kept = createKeptFile(file, 5);
  kept.set(() => ({ a: 1 }));
  kept.set(() => ({ a: 2 }));
  assert.equal(fs.existsSync(file), false);
  await wait(60);
  assert.deepEqual(stored(file), { a: 2 });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.rmSync(file);
  kept.flush();
  assert.equal(fs.existsSync(file), false);
  kept.set(() => ({ a: 3 }));
  kept.flush();
  assert.deepEqual(stored(file), { a: 3 });
});

test('a file that cannot be written stays in memory, and is written when it can', (context) => {
  const blocker = path.join(folder(context), 'taken');
  fs.writeFileSync(blocker, 'a file where a folder should be');
  const file = path.join(blocker, 'kept.json');
  const kept = createKeptFile(file);
  kept.set(() => ({ a: 1 }));
  kept.flush();
  assert.deepEqual(kept.get(), { a: 1 });
  fs.rmSync(blocker);
  kept.flush();
  assert.deepEqual(stored(file), { a: 1 });
});

test('with no file it is memory alone', () => {
  const kept = createKeptFile(null);
  kept.set(() => ({ a: 1 }));
  kept.flush();
  assert.deepEqual(kept.get(), { a: 1 });
});

const COLUMNS = preference<number>('git.columns', 3, (value) => (typeof value === 'number' ? value : undefined));

test('a preference has its fallback until a good value is stored, and keys it does not know stay', (context) => {
  const file = path.join(folder(context), 'interface.json');
  fs.writeFileSync(file, '{"later.key":true,"git.columns":"many"}');
  const preferences = createPreferences(file);
  assert.equal(preferences.get(COLUMNS), 3);
  preferences.set(COLUMNS, 5);
  assert.equal(preferences.get(COLUMNS), 5);
  preferences.kept.flush();
  assert.deepEqual(stored(file), { 'later.key': true, 'git.columns': 5 });
});

test('a draft is kept, dropped when empty, and goes with the id it was given', () => {
  const drafts = createDrafts(null);
  assert.equal(drafts.read('chat:a'), '');
  drafts.keep('chat:a', 'hello');
  const same = drafts.kept.get();
  drafts.keep('chat:a', 'hello');
  assert.equal(drafts.kept.get(), same);
  drafts.move('chat:a', 'chat:a');
  drafts.move('chat:none', 'chat:b');
  assert.equal(drafts.read('chat:a'), 'hello');
  drafts.move('chat:a', 'chat:b');
  assert.deepEqual(drafts.kept.get(), { 'chat:b': 'hello' });
  // What the new id holds already stays.
  drafts.keep('chat:c', 'other');
  drafts.move('chat:b', 'chat:c');
  assert.deepEqual(drafts.kept.get(), { 'chat:c': 'other' });
  drafts.keep('chat:c', '');
  assert.deepEqual(drafts.kept.get(), {});
});

test('what holds a key that was moved goes on under the new one, until the old key is taken up anew', () => {
  const drafts = createDrafts(null);
  drafts.move('chat:a', 'chat:b');
  drafts.keep('chat:a', 'typed late');
  assert.deepEqual(drafts.kept.get(), { 'chat:b': 'typed late' });
  drafts.move('chat:b', 'chat:c');
  // The same move heard twice takes nothing away.
  drafts.move('chat:b', 'chat:c');
  assert.deepEqual([drafts.read('chat:a'), drafts.read('chat:c')], ['typed late', 'typed late']);
  // Back to an id it had: nothing goes round.
  drafts.move('chat:c', 'chat:a');
  assert.deepEqual([drafts.read('chat:a'), drafts.read('chat:b')], ['typed late', 'typed late']);
  drafts.claim('chat:b');
  assert.equal(drafts.read('chat:b'), '');
});

test('only so many drafts are kept: the one written longest ago goes', () => {
  const drafts = createDrafts(null);
  for (let at = 0; at <= MOST_DRAFTS; at += 1) drafts.keep(`d${at}`, 'x');
  assert.equal(Object.keys(drafts.kept.get()).length, MOST_DRAFTS);
  assert.deepEqual([drafts.read('d0'), drafts.read('d1')], ['', 'x']);
});

test('the shell keeps both files in its folder, or nothing on disk', (context) => {
  const dir = path.join(folder(context), 'server');
  const stores = createShellStores(dir);
  stores.preferences.set(COLUMNS, 4);
  stores.drafts.keep('chat:a', 'later');
  flushStores(stores);
  assert.deepEqual(stored(path.join(dir, 'interface.json')), { 'git.columns': 4 });
  assert.deepEqual(stored(path.join(dir, 'drafts.json')), { 'chat:a': 'later' });
  assert.equal(createShellStores(dir).drafts.read('chat:a'), 'later');
  const memory = createShellStores(null);
  memory.drafts.keep('chat:a', 'x');
  flushStores(memory);
});
