// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech models on the disk: which are there, downloading them one at a time, cancelling, deleting.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { sampleBytes, serveFile, sha256 } = require('../testing/model-server');
const { ENGINES } = require(srcPaths.file('src/main/speech/catalog'));
const { SpeechModels } = require(srcPaths.file('src/main/speech/models'));

const DETECTOR = sampleBytes(2_000);
const FIRST = sampleBytes(200_000);
const LARGE = sampleBytes(12_000_000);
const SECOND = sampleBytes(90_000);

const fileOf = (name, bytes, commit) => ({ name, repository: 'someone/model', commit: commit.repeat(40), bytes: bytes.length, sha256: sha256(bytes) });

/** Two engines and the voice detector, each on a server of its own. */
async function setUp(t, { free = 10 ** 12, first = FIRST } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-models-'));
  t.after(() => { fs.rmSync(folder, { recursive: true, force: true }); });
  const servers = { 'detector.gguf': await serveFile(t, DETECTOR), 'first.gguf': await serveFile(t, first), 'second.gguf': await serveFile(t, SECOND) };
  const detector = fileOf('detector.gguf', DETECTOR, 'd');
  const engines = [{ id: 'first', file: fileOf('first.gguf', first, 'a') }, { id: 'second', file: fileOf('second.gguf', SECOND, 'b') }];
  let changes = 0;
  const open = () => new SpeechModels({
    dir: folder, fetchImpl: fetch, freeBytes: () => free, stallMs: 2000, onChange: () => { changes += 1; },
    catalog: { engines, filesOf: (engine) => [detector, engine.file], addressOf: (file) => servers[file.name].address },
  });
  const models = open();
  t.after(() => { models.close(); });
  return { models, open, servers, engines, folder, changes: () => changes, files: () => (fs.existsSync(folder) ? fs.readdirSync(folder).sort() : []) };
}

const stateOf = (models, id) => models.statusOf(id).state;
const until = async (ready) => { while (!ready()) await new Promise((resolve) => { setTimeout(resolve, 5); }); };

test('nothing is there at first, and each engine says how much it takes', async (t) => {
  const { models } = await setUp(t);
  assert.deepEqual(models.list(), [
    { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null },
    { id: 'second', state: 'missing', bytes: 0, totalBytes: 92_000, error: null },
  ]);
  assert.equal(models.pathsOf('first'), null);
});

test('a download brings the engine and the voice detector, and says how far it is', async (t) => {
  const { models, files, folder, changes } = await setUp(t);
  const done = models.download('first');
  assert.equal(stateOf(models, 'first'), 'waiting');
  await done;
  assert.deepEqual(files(), ['aaaaaaaa-first.gguf', 'dddddddd-detector.gguf']);
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'ready', bytes: 202_000, totalBytes: 202_000, error: null });
  assert.deepEqual(models.pathsOf('first'), { detector: path.join(folder, 'dddddddd-detector.gguf'), engine: path.join(folder, 'aaaaaaaa-first.gguf') });
  assert.ok(changes() >= 4, String(changes()));
});

test('a large download is told a hundredth at a time, not at each piece that comes', async (t) => {
  const { models, changes } = await setUp(t, { first: LARGE });
  await models.download('first');
  assert.ok(changes() >= 50 && changes() <= 110, String(changes()));
});

test('two requests for one engine are one download', async (t) => {
  const { models, servers } = await setUp(t);
  await Promise.all([models.download('first'), models.download('first')]);
  assert.deepEqual(servers['first.gguf'].asked, [null]);
  await models.download('first');
  assert.deepEqual(servers['first.gguf'].asked, [null]);
});

test('engines are downloaded one at a time, and the detector once for both', async (t) => {
  const { models, servers } = await setUp(t);
  servers['first.gguf'].behave.stallAfter = 50_000;
  const first = models.download('first').catch((err) => err.code);
  const second = models.download('second');
  await until(() => stateOf(models, 'first') === 'downloading' && models.statusOf('first').bytes > 2_000);
  assert.equal(stateOf(models, 'second'), 'waiting');
  assert.deepEqual(servers['second.gguf'].asked, []);
  models.cancel('first');
  assert.equal(await first, 'cancelled');
  await second;
  assert.equal(stateOf(models, 'second'), 'ready');
  assert.deepEqual(servers['detector.gguf'].asked, [null]);
});

test('a cancelled download leaves nothing of the engine, and no error to show', async (t) => {
  const { models, servers, files } = await setUp(t);
  servers['first.gguf'].behave.stallAfter = 50_000;
  const first = models.download('first').catch((err) => err.code);
  await until(() => models.statusOf('first').bytes > 2_000);
  models.cancel('first');
  assert.equal(await first, 'cancelled');
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null });
  assert.deepEqual(files(), []);
});

test('a download cancelled while it waits never starts', async (t) => {
  const { models, servers } = await setUp(t);
  const first = models.download('first');
  const second = models.download('second').catch((err) => err.code);
  models.cancel('second');
  assert.equal(await second, 'cancelled');
  await first;
  assert.deepEqual(servers['second.gguf'].asked, []);
  models.cancel('second');
  assert.equal(stateOf(models, 'second'), 'missing');
});

test('what an earlier download left goes at once when the new one is cancelled while it waits', async (t) => {
  const { models, servers, files } = await setUp(t);
  servers['first.gguf'].behave.cutAfter = 50_000;
  await assert.rejects(models.download('first'), { code: 'offline' });
  servers['second.gguf'].behave.stallAfter = 20_000;
  const second = models.download('second').catch((err) => err.code);
  await until(() => models.statusOf('second').bytes > 2_000);
  const first = models.download('first').catch((err) => err.code);
  models.cancel('first');
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null });
  assert.deepEqual(files().filter((name) => name.includes('first')), []);
  models.cancel('second');
  assert.deepEqual([await first, await second], ['cancelled', 'cancelled']);
});

test('after a dropped network the engine is there in part, says why, and goes on when asked again', async (t) => {
  const { models, servers } = await setUp(t);
  servers['first.gguf'].behave.cutAfter = 50_000;
  await assert.rejects(models.download('first'), { code: 'offline' });
  const { state, bytes, error } = models.statusOf('first');
  assert.equal(state, 'partial');
  assert.ok(bytes > 2_000 && bytes <= 52_000, String(bytes));
  assert.equal(error.code, 'offline');
  assert.ok(error.message);
  delete servers['first.gguf'].behave.cutAfter;
  await models.download('first');
  assert.equal(models.statusOf('first').error, null);
  assert.match(servers['first.gguf'].asked[1], /^bytes=\d+-$/);
});

test('what an interrupted download left can be thrown away without starting it again', async (t) => {
  const { models, servers, files } = await setUp(t);
  servers['first.gguf'].behave.cutAfter = 50_000;
  await assert.rejects(models.download('first'), { code: 'offline' });
  models.cancel('first');
  assert.equal(stateOf(models, 'first'), 'missing');
  assert.deepEqual(files(), []);
});

test('an app closed halfway finds the part when it opens again', async (t) => {
  const { models, open, servers } = await setUp(t);
  servers['first.gguf'].behave.stallAfter = 50_000;
  const first = models.download('first').catch((err) => err.code);
  await until(() => models.statusOf('first').bytes > 2_000);
  models.close();
  assert.equal(await first, 'cancelled');
  delete servers['first.gguf'].behave.stallAfter;
  const again = open();
  assert.equal(stateOf(again, 'first'), 'partial');
  await again.download('first');
  assert.equal(stateOf(again, 'first'), 'ready');
  assert.match(servers['first.gguf'].asked[1], /^bytes=\d+-$/);
});

test('without room the error has the numbers to show', async (t) => {
  const { models } = await setUp(t, { free: 1_000 });
  await assert.rejects(models.download('first'), { code: 'disk-full' });
  const { error } = models.statusOf('first');
  assert.equal(error.code, 'disk-full');
  assert.equal(error.free, 1_000);
  assert.ok(error.needed > 1_000);
});

test('an error that is not of the download is told too', async (t) => {
  const { models, folder } = await setUp(t);
  fs.rmSync(folder, { recursive: true });
  fs.writeFileSync(folder, 'not a folder');
  await assert.rejects(models.download('first'), { code: 'EEXIST' });
  assert.deepEqual(models.statusOf('first').error.code, 'failed');
});

test('deleting an engine keeps the detector for the others, and the last one takes it along', async (t) => {
  const { models, files } = await setUp(t);
  await models.download('first');
  await models.download('second');
  models.remove('first');
  assert.deepEqual(files(), ['bbbbbbbb-second.gguf', 'dddddddd-detector.gguf']);
  assert.equal(stateOf(models, 'first'), 'missing');
  assert.equal(stateOf(models, 'second'), 'ready');
  models.remove('second');
  assert.deepEqual(files(), []);
});

test('deleting an engine that is coming stops it', async (t) => {
  const { models, servers, files } = await setUp(t);
  servers['first.gguf'].behave.stallAfter = 50_000;
  const first = models.download('first').catch((err) => err.code);
  await until(() => models.statusOf('first').bytes > 2_000);
  models.remove('first');
  assert.equal(await first, 'cancelled');
  assert.deepEqual(files(), []);
});

test('the files of an older catalog go once the new ones are there', async (t) => {
  const { models, folder, files } = await setUp(t);
  fs.writeFileSync(path.join(folder, 'eeeeeeee-first.gguf'), 'the version before');
  fs.writeFileSync(path.join(folder, 'eeeeeeee-first.gguf.part'), 'and its part');
  fs.writeFileSync(path.join(folder, 'bbbbbbbb-second.gguf.part'), 'to go on with');
  assert.equal(stateOf(models, 'first'), 'missing');
  await models.download('first');
  assert.deepEqual(files(), ['aaaaaaaa-first.gguf', 'bbbbbbbb-second.gguf.part', 'dddddddd-detector.gguf']);
});

test('a model that went bad on the disk is found out and thrown away', async (t) => {
  const { models, files } = await setUp(t);
  await models.download('first');
  assert.equal(await models.isIntact('first'), true);
  const { engine } = models.pathsOf('first');
  const bytes = fs.readFileSync(engine);
  bytes[1000] ^= 1;
  fs.writeFileSync(engine, bytes);
  assert.equal(stateOf(models, 'first'), 'ready');
  assert.equal(await models.isIntact('first'), false);
  assert.equal(stateOf(models, 'first'), 'missing');
  assert.equal(models.statusOf('first').error.code, 'damaged');
  assert.deepEqual(files(), ['dddddddd-detector.gguf']);
  assert.equal(await models.isIntact('first'), false);
});

test('a file of the wrong size is not the engine', async (t) => {
  const { models, engines, folder } = await setUp(t);
  await models.download('first');
  fs.writeFileSync(path.join(folder, `aaaaaaaa-${engines[0].file.name}`), 'cut');
  assert.equal(stateOf(models, 'first'), 'missing');
  await models.download('first');
  assert.equal(stateOf(models, 'first'), 'ready');
});

test('an engine that is not in the catalog cannot be asked for', async (t) => {
  const { models } = await setUp(t);
  assert.throws(() => models.statusOf('gone'), /no dictation engine called gone/);
  await assert.rejects(models.download('gone'), /no dictation engine called gone/);
});

test('without a catalog of its own it is the app\'s', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-models-'));
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  const models = new SpeechModels({ dir, fetchImpl: fetch, freeBytes: () => 0, stallMs: 1000, onChange: () => {} });
  assert.deepEqual(models.list().map((status) => status.id), ENGINES.map((engine) => engine.id));
});
