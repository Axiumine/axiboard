// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders a phone browses are asked off the main thread first (src/main/remote-folder-probe.ts, and
// listFoldersForPhone in src/main/remote-files.ts): a folder that does not answer is told to the phone, and does not
// hold the app.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { folderAnswers } = require(srcPaths.file('remote-folder-probe'));
const { listFoldersForPhone } = require(srcPaths.file('remote-files'));

function tempFolder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-probe-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** Make the folder `dead` never answer to readdir, and count the calls. `release()` lets them end. */
function deadFolder(t, dead) {
  const original = fs.promises.readdir;
  const calls = [];
  const pending = [];
  t.mock.method(fs.promises, 'readdir', (folder, ...rest) => {
    if (folder !== dead) return original(folder, ...rest);
    calls.push(folder);
    return new Promise((resolve) => pending.push(resolve));
  });
  const release = () => {
    for (const resolve of pending) resolve([]);
  };
  t.after(release);
  return { calls, release };
}

test('a folder with links in it, a folder that is not there and a file all answer', async (t) => {
  const root = tempFolder(t);
  fs.mkdirSync(path.join(root, 'real'));
  fs.symlinkSync(path.join(root, 'real'), path.join(root, 'link'));
  fs.symlinkSync(path.join(root, 'nowhere'), path.join(root, 'broken'));
  fs.writeFileSync(path.join(root, 'file.txt'), 'x');
  assert.equal(await folderAnswers(root), true);
  assert.equal(await folderAnswers(path.join(root, 'missing')), true, 'what fails fails in the listing, in its own words');
  assert.equal(await folderAnswers(path.join(root, 'file.txt')), true);
});

test('a folder that does not answer in time is told so, is asked once while it is pending, and answers again when it recovers', async (t) => {
  const root = tempFolder(t);
  const dead = path.join(root, 'mount');
  const { calls, release } = deadFolder(t, dead);
  assert.equal(await folderAnswers(dead, 10), false);
  assert.equal(await folderAnswers(dead, 10), false);
  assert.equal(calls.length, 1, 'the second request joins the first, a thread of the pool is not spent on each');
  release();
  assert.equal(await folderAnswers(dead, 1000), true);
  assert.equal(calls.length, 1, 'the answer that came is the answer');
  assert.equal(await folderAnswers(dead, 10), false, 'asked afresh once the earlier answer is gone');
  assert.equal(calls.length, 2);
});

test('a phone is told that a folder does not answer, and is not given a listing from the main thread', async () => {
  let listed = 0;
  const list = () => {
    listed += 1;
    return { path: '/m', parent: '/', folders: [] };
  };
  assert.deepEqual(await listFoldersForPhone('/m', {}, { answers: async () => false, list }), { error: 'This folder is not answering: is its drive or server connected?' });
  assert.equal(listed, 0);
  assert.equal((await listFoldersForPhone('/m', {}, { answers: async () => true, list })).path, '/m');
  assert.equal(listed, 1);
});

test('the home folder is asked when the phone names none, and a path that is not absolute is not asked at all', async () => {
  const asked = [];
  const answers = async (folder) => {
    asked.push(folder);
    return true;
  };
  await listFoldersForPhone(undefined, {}, { answers });
  assert.deepEqual(asked, [os.homedir()]);
  assert.deepEqual(await listFoldersForPhone('relative/path', {}, { answers }), { error: 'The path must be absolute' });
  assert.deepEqual(asked, [os.homedir()]);
});

test('a folder of the computer is listed as before, through the probe', async (t) => {
  const root = tempFolder(t);
  fs.mkdirSync(path.join(root, 'Alpha'));
  fs.mkdirSync(path.join(root, '.hidden'));
  const listing = await listFoldersForPhone(root);
  assert.deepEqual(
    listing.folders.map((folder) => folder.name),
    ['Alpha'],
  );
});
