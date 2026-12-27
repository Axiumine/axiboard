// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech models that another app of the computer has: where they are looked for, which ones are of use, and that
// looking changes nothing.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { otherAppIn } = require('../testing/other-app-fakes');
const { CORE_ML_ENGINES, foundEngines, otherAppsOf, sharedFile } = require(srcPaths.file('src/main/speech/other-apps'));

const [V3, PRO] = CORE_ML_ENGINES;
const FILE = { name: 'model.gguf', bytes: 5_000 };

function setUp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'other-apps-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, ...otherAppIn(root) };
}

test('FluidVoice is looked for on a Mac, in its two folders, and nowhere else', () => {
  assert.deepEqual(otherAppsOf('darwin', '/home'), [{ name: 'FluidVoice', files: path.join('/home', 'Library/Caches/WhisperModels'), coreMl: path.join('/home', 'Library/Application Support/FluidAudio/Models') }]);
  for (const platform of ['win32', 'linux']) assert.deepEqual(otherAppsOf(platform, '/home'), []);
});

test('a file of the catalog is found by its name and its size: a part of it, or a folder, is not it', (t) => {
  const { app, putFile } = setUp(t);
  assert.equal(sharedFile([app], FILE), null);
  putFile('model.gguf', 4_999);
  assert.equal(sharedFile([app], FILE), null, 'it is still coming');
  const at = putFile('model.gguf', 5_000);
  assert.deepEqual(sharedFile([app], FILE), { app: 'Another app', at, bytes: 5_000 });
  assert.equal(sharedFile([], FILE), null);
  const { size } = fs.statSync(app.files);
  assert.equal(sharedFile([{ ...app, files: path.dirname(app.files) }], { name: 'files', bytes: size }), null, 'a folder');
});

test('a link is not taken for the file: what it points to could be anything', { skip: process.platform === 'win32' && 'links need a right there' }, (t) => {
  const { app, putFile } = setUp(t);
  fs.symlinkSync(putFile('elsewhere.gguf', 5_000), path.join(app.files, 'model.gguf'));
  assert.equal(sharedFile([app], FILE), null);
});

test('a Core ML model is found when all of its parts are there, with what it takes on the disk', (t) => {
  const { app, putModel } = setUp(t);
  assert.deepEqual(foundEngines([app]), []);
  putModel(PRO.folders[0], { without: 'Encoder.mlmodelc' });
  assert.deepEqual(foundEngines([app]), [], 'it is still coming');
  const at = putModel(PRO.folders[0]);
  assert.deepEqual(foundEngines([app]), [{ ...PRO, shared: { app: 'Another app', at, bytes: 50 } }]);
  assert.deepEqual(foundEngines([{ ...app, coreMl: null }]), [], 'nothing runs it here');
});

test('one that is there twice is offered once', (t) => {
  const { app, putModel } = setUp(t);
  putModel(V3.folders[1]);
  const at = putModel(V3.folders[0]);
  assert.deepEqual(
    foundEngines([app]).map(({ id, shared }) => [id, shared.at]),
    [[V3.id, at]],
  );
});

test('a folder that goes while it is measured counts for nothing, and does not stop the list', (t) => {
  const { app, putModel } = setUp(t);
  putModel(V3.folders[0]);
  t.mock.method(fs, 'readdirSync', () => {
    throw new Error('ENOENT');
  });
  assert.deepEqual(
    foundEngines([app]).map(({ shared }) => shared.bytes),
    [0],
  );
});

test('each one has an id of its own, a licence, whom to credit, and what to know before its first use', () => {
  assert.equal(new Set(CORE_ML_ENGINES.map(({ id }) => id)).size, CORE_ML_ENGINES.length);
  for (const { license, note, bestOn, languageCode } of CORE_ML_ENGINES) {
    assert.match(license.url, /^https:\/\//);
    assert.match(license.page, /^https:\/\//);
    assert.ok(license.credit);
    assert.match(note, /up to a minute/);
    assert.deepEqual([bestOn, languageCode('it')], [null, undefined]);
  }
});
