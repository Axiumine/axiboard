// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dictation engines: what each one is downloaded from, and which one is used.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { ENGINES, VOICE_DETECTOR, addressOf, bestEngine, ownFilesOf, settledEngine, storedName, suggestedEngine } = require(srcPaths.file('src/main/speech/catalog'));

const engine = (id, bestOn) => ({ id, bestOn });

test('every file is fixed to a commit, with its size and its SHA-256', () => {
  for (const file of [VOICE_DETECTOR, ...ENGINES.flatMap(ownFilesOf)]) {
    assert.match(file.commit, /^[0-9a-f]{40}$/, file.name);
    assert.match(file.sha256, /^[0-9a-f]{64}$/, file.name);
    assert.ok(Number.isSafeInteger(file.bytes) && file.bytes > 1_000_000, file.name);
    assert.equal(addressOf(file), ['https://huggingface.co', file.repository, 'resolve', file.commit, ...(file.folder ? [file.folder] : []), file.name].join('/'));
  }
});

test('no two engines share an id or a file, and each one says its licence and whom to credit', () => {
  assert.equal(new Set(ENGINES.map((entry) => entry.id)).size, ENGINES.length);
  const files = ENGINES.flatMap(ownFilesOf);
  assert.equal(new Set(files.map((file) => file.sha256)).size, files.length);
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

test('the best engine is another with a graphics card and without', () => {
  assert.equal(bestEngine(true).id, 'qwen3-asr-1.7b');
  assert.equal(bestEngine(false).id, 'parakeet-ultra');
});

test('the engine the user chose is used, whatever the language', () => {
  assert.equal(settledEngine({ chosen: 'nemotron-3.5-asr', language: 'it' }).id, 'nemotron-3.5-asr');
  assert.equal(settledEngine({ chosen: 'qwen3-asr-1.7b', language: 'de' }).id, 'qwen3-asr-1.7b');
});

test('without a choice, or with one that is no longer in the catalog, it is TinyASR for who speaks one of its languages', () => {
  for (const chosen of [null, '', 'gone']) for (const language of ['en', 'es', 'it', 'pt', '']) assert.equal(settledEngine({ chosen, language }).id, 'tinyasr-en-es-it-pt', `${chosen} ${language}`);
  for (const language of ['de', 'fr', 'ja']) assert.equal(settledEngine({ chosen: null, language }), undefined, 'the graphics card decides');
  assert.equal(ENGINES.filter(({ isSuggested }) => isSuggested).length, 1);
});

test('an entry can leave the catalog, or join it, with nothing else to change', () => {
  const left = [engine('a', 'cpu'), engine('b', null)];
  assert.equal(bestEngine(true, left).id, 'a');
  assert.equal(bestEngine(true, [...left, engine('c', 'gpu')]).id, 'c');
  assert.throws(() => bestEngine(true, []), /no dictation engine/);
  assert.equal(suggestedEngine('it', left), undefined);
  assert.equal(suggestedEngine('de', [...left, { ...engine('d', null), isSuggested: true }]).id, 'd', 'one that writes every language');
});

test('each engine is told the language the way it wants it', () => {
  const said = (id, language) => ENGINES.find((entry) => entry.id === id).languageCode(language);
  assert.equal(said('qwen3-asr-1.7b', 'it'), 'it');
  assert.equal(said('qwen3-asr-1.7b', null), undefined);
  assert.equal(said('parakeet-ultra', 'it'), undefined);
  assert.equal(said('nemotron-3.5-asr', 'it'), 'auto');
});

test('TinyASR brings two files beside its model, and is the best of no computer', () => {
  const tiny = ENGINES.find((entry) => entry.id === 'tinyasr-en-es-it-pt');
  assert.deepEqual(
    ownFilesOf(tiny).map(({ name }) => name),
    ['en-es-it-pt.tzf.gz', 'silero_vad.onnx.gz', 'tinylid.bin.gz'],
  );
  assert.equal(addressOf(tiny.file), `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${tiny.file.commit}/models/en-es-it-pt.tzf.gz`);
  assert.deepEqual([tiny.bestOn, tiny.languageCode('it'), tiny.languageCode(null)], [null, 'it', undefined]);
  assert.deepEqual(tiny.languages, ['en', 'es', 'it', 'pt']);
  assert.match(tiny.note, /English, Spanish, Italian and Portuguese only/);
});

test('an engine that says which languages it writes says no other, and the rest write any', () => {
  for (const { id, languages } of ENGINES) assert.equal(languages !== undefined, id.startsWith('tinyasr-'), id);
});
