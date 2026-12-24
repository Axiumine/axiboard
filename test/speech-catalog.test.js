// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dictation engines: what each one is downloaded from, and which one is used.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { ENGINES, VOICE_DETECTOR, addressOf, engineFor, engineWithId, filesOf, storedName } = require(srcPaths.file('src/main/speech/catalog'));

const engine = (id, bestOn) => ({ id, bestOn });

test('every file is fixed to a commit, with its size and its SHA-256', () => {
  for (const file of [VOICE_DETECTOR, ...ENGINES.map((entry) => entry.file)]) {
    assert.match(file.commit, /^[0-9a-f]{40}$/, file.name);
    assert.match(file.sha256, /^[0-9a-f]{64}$/, file.name);
    assert.ok(Number.isSafeInteger(file.bytes) && file.bytes > 1_000_000, file.name);
    assert.equal(addressOf(file), `https://huggingface.co/${file.repository}/resolve/${file.commit}/${file.name}`);
  }
});

test('no two engines share an id or a file, and each one says its licence and whom to credit', () => {
  assert.equal(new Set(ENGINES.map((entry) => entry.id)).size, ENGINES.length);
  assert.equal(new Set(ENGINES.map((entry) => entry.file.sha256)).size, ENGINES.length);
  for (const { license, id } of ENGINES) {
    assert.ok(license.name && license.credit, id);
    assert.match(license.url, /^https:\/\//, id);
    assert.match(license.page, /^https:\/\/huggingface\.co\//, id);
  }
});

test('a file is kept under a name of its own version: another commit never passes for it', () => {
  const [{ file }] = ENGINES;
  assert.equal(storedName(file), `${file.commit.slice(0, 8)}-${file.name}`);
  assert.notEqual(storedName({ ...file, commit: 'f'.repeat(40) }), storedName(file));
});

test('an engine needs the voice detector with it', () => {
  assert.deepEqual(filesOf(ENGINES[0]), [VOICE_DETECTOR, ENGINES[0].file]);
});

test('without a choice, the engine is the one that is best with a graphics card, or without', () => {
  assert.equal(engineFor({ chosen: null, gpu: true }).id, 'qwen3-asr-1.7b');
  assert.equal(engineFor({ chosen: null, gpu: false }).id, 'parakeet-ultra');
});

test('the engine the user chose is used wherever it runs', () => {
  assert.equal(engineFor({ chosen: 'nemotron-3.5-asr', gpu: true }).id, 'nemotron-3.5-asr');
  assert.equal(engineFor({ chosen: 'qwen3-asr-1.7b', gpu: false }).id, 'qwen3-asr-1.7b');
});

test('a chosen engine that is no longer in the catalog gives way to the usual one', () => {
  assert.equal(engineFor({ chosen: 'gone', gpu: false }).id, 'parakeet-ultra');
  assert.equal(engineWithId('gone'), null);
  assert.equal(engineWithId(ENGINES[1].id), ENGINES[1]);
});

test('an entry can leave the catalog, or join it, with nothing else to change', () => {
  const left = [engine('a', 'cpu'), engine('b', null)];
  assert.equal(engineFor({ chosen: null, gpu: true }, left).id, 'a');
  assert.equal(engineFor({ chosen: null, gpu: true }, [...left, engine('c', 'gpu')]).id, 'c');
  assert.throws(() => engineFor({ chosen: null, gpu: true }, []), /no dictation engine/);
});

test('each engine is told the language the way it wants it', () => {
  const said = (id, language) => engineWithId(id).languageCode(language);
  assert.equal(said('qwen3-asr-1.7b', 'it'), 'it');
  assert.equal(said('qwen3-asr-1.7b', null), undefined);
  assert.equal(said('parakeet-ultra', 'it'), undefined);
  assert.equal(said('nemotron-3.5-asr', 'it'), 'auto');
});
