// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/squad-store.ts that test/squad-store.test.js leaves out: a squad folder that cannot be read for
// another reason than being new (the error is the caller's, not an empty squad).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createSquadStore } = require(srcPaths.file('squad-store'));

function makeStore(t) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'squads-cov-')), 'squads');
  t.after(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));
  return { dir, store: createSquadStore({ dir, now: () => Date.UTC(2026, 11, 2, 10, 0, 0) }) };
}

test('a squad without messages or claims is empty, and one whose files cannot be read is an error', (t) => {
  const { dir, store } = makeStore(t);
  assert.deepEqual(store.claims('sq'), []);
  assert.deepEqual(store.unread('sq', 'dev1'), []);
  fs.mkdirSync(path.join(dir, 'sq'), { recursive: true });
  // A folder where claims.json should be, and a file where the messages folder should be.
  fs.mkdirSync(path.join(dir, 'sq', 'claims.json'));
  assert.throws(() => store.claims('sq'), /EISDIR/);
  fs.writeFileSync(path.join(dir, 'sq', 'messages'), 'a file');
  assert.throws(() => store.unread('sq', 'dev1'), /ENOTDIR/);
});

test('a message file that lacks its headers or its blank line is read as far as it goes', (t) => {
  const { dir, store } = makeStore(t);
  fs.mkdirSync(path.join(dir, 'sq', 'messages'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'sq', 'messages', '0001-a-to-dev1.md'), 'From: a\nTo: dev1\nSubject: only headers');
  assert.deepEqual(store.unread('sq', 'dev1', { peek: true }), [{ number: 1, from: 'a', to: 'dev1', subject: 'only headers', at: null, body: '' }]);
  fs.writeFileSync(path.join(dir, 'sq', 'messages', '0002-nobody-to-nobody.md'), 'nothing that looks like a header');
  const story = fs.readFileSync(store.writeStory('sq', []), 'utf8');
  assert.match(story, /### 0002 · null → null: \n\nAt: null\n\n\n/);
});

test('a cursor that is not a number to count from starts the messages again, and one that is a number is kept', (t) => {
  const { dir, store } = makeStore(t);
  store.post({ squadId: 'sq', from: 'a', to: 'dev1', subject: 'one', body: 'x' });
  store.post({ squadId: 'sq', from: 'a', to: 'dev1', subject: 'two', body: 'y' });
  fs.mkdirSync(path.join(dir, 'sq', 'cursors'), { recursive: true });
  for (const junk of ['junk', '-3', '0', '1.5']) {
    fs.writeFileSync(path.join(dir, 'sq', 'cursors', 'dev1'), junk);
    assert.deepEqual(
      store.unread('sq', 'dev1', { peek: true }).map((message) => message.subject),
      ['one', 'two'],
      junk,
    );
  }
  fs.writeFileSync(path.join(dir, 'sq', 'cursors', 'dev1'), '1');
  assert.deepEqual(
    store.unread('sq', 'dev1', { peek: true }).map((message) => message.subject),
    ['two'],
  );
});

test('claims that are not a list, or are not claims, are no claims', (t) => {
  const { dir, store } = makeStore(t);
  fs.mkdirSync(path.join(dir, 'sq'), { recursive: true });
  const file = path.join(dir, 'sq', 'claims.json');
  fs.writeFileSync(file, '{"path":"/a"}');
  assert.deepEqual(store.claims('sq'), []);
  const until = '2026-12-02T11:00:00.000Z';
  fs.writeFileSync(file, JSON.stringify([null, { path: 5, by: 'dev1', until }, { path: '/a', by: 5, until }, { path: '/a', by: 'dev1' }, { path: '/b', by: 'dev1', until }]));
  assert.deepEqual(store.claims('sq'), [{ path: '/b', by: 'dev1', until }]);
});

test('a claim released by an absolute path needs no folder', (t) => {
  const { store } = makeStore(t);
  store.claim('sq', 'dev1', { folder: '/work', paths: ['a.js', 'b.js'], minutes: 60 });
  assert.equal(store.release('sq', 'dev1', [path.resolve('/work/a.js')]), 1);
  assert.deepEqual(
    store.claims('sq').map((claim) => claim.path),
    [path.resolve('/work/b.js')],
  );
});
