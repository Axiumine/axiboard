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
const { otherAppIn } = require('../testing/other-app-fakes');
const { ENGINES } = require(srcPaths.file('src/main/speech/catalog'));
const { SpeechModels } = require(srcPaths.file('src/main/speech/models'));

const DETECTOR = sampleBytes(2_000);
const FIRST = sampleBytes(200_000);
const LARGE = sampleBytes(12_000_000);
const SECOND = sampleBytes(90_000);
/** An engine with files beside its model. */
const TINY = { 'model.tzf.gz': sampleBytes(60_000), 'voice.onnx.gz': sampleBytes(3_000), 'languages.bin.gz': sampleBytes(150_000) };

const fileOf = (name, bytes, commit) => ({ name, repository: 'someone/model', commit: commit.repeat(40), bytes: bytes.length, sha256: sha256(bytes) });

/** Two engines and the voice detector, each on a server of its own. */
async function setUp(t, { free = 10 ** 12, first = FIRST, otherApps = [], fetchImpl = fetch, isTiny = false } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-models-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const servers = { 'detector.gguf': await serveFile(t, DETECTOR), 'first.gguf': await serveFile(t, first), 'second.gguf': await serveFile(t, SECOND) };
  const detector = fileOf('detector.gguf', DETECTOR, 'd');
  const engines = [
    { id: 'first', file: fileOf('first.gguf', first, 'a') },
    { id: 'second', file: fileOf('second.gguf', SECOND, 'b') },
  ];
  if (isTiny) {
    for (const [name, bytes] of Object.entries(TINY)) servers[name] = await serveFile(t, bytes);
    const [file, voice, languages] = Object.entries(TINY).map(([name, bytes]) => fileOf(name, bytes, 'c'));
    engines.push({ id: 'tiny', file, tinyAsr: { voice, languages } });
  }
  let changes = 0;
  const open = () =>
    new SpeechModels({
      dir: folder,
      fetchImpl,
      freeBytes: () => free,
      stallMs: 2000,
      onChange: () => {
        changes += 1;
      },
      otherApps,
      catalog: { engines, detector, addressOf: (file) => servers[file.name].address },
    });
  const models = open();
  t.after(() => {
    models.close();
  });
  return { models, open, servers, engines, folder, changes: () => changes, files: () => (fs.existsSync(folder) ? fs.readdirSync(folder).sort() : []) };
}

const stateOf = (models, id) => models.statusOf(id).state;
const until = async (ready) => {
  while (!ready())
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
};

test('nothing is there at first, and each engine says how much it takes', async (t) => {
  const { models } = await setUp(t);
  assert.deepEqual(models.list(), [
    { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null, files: [] },
    { id: 'second', state: 'missing', bytes: 0, totalBytes: 92_000, error: null, files: [] },
  ]);
  assert.deepEqual([models.pathsOf('first'), models.detector()], [null, null]);
});

test('a download brings the engine and the voice detector, and says how far it is', async (t) => {
  const { models, files, folder, changes } = await setUp(t);
  const done = models.download('first');
  assert.equal(stateOf(models, 'first'), 'waiting');
  await done;
  assert.deepEqual(files(), ['aaaaaaaa-first.gguf', 'dddddddd-detector.gguf']);
  const [engine, detector] = ['aaaaaaaa-first.gguf', 'dddddddd-detector.gguf'].map((name) => path.join(folder, name));
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'ready', bytes: 202_000, totalBytes: 202_000, error: null, files: [{ path: engine, bytes: 200_000 }] });
  assert.deepEqual(models.detector(), { path: detector, bytes: 2_000 }, 'it belongs to every engine, and is told apart');
  assert.deepEqual(models.pathsOf('first'), { detector, engine });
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
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null, files: [] });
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
  assert.deepEqual(models.statusOf('first'), { id: 'first', state: 'missing', bytes: 0, totalBytes: 202_000, error: null, files: [] });
  assert.deepEqual(
    files().filter((name) => name.includes('first')),
    [],
  );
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

test("without a catalog of its own it is the app's", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-models-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const models = new SpeechModels({ dir, fetchImpl: fetch, freeBytes: () => 0, stallMs: 1000, onChange: () => {} });
  assert.deepEqual(
    models.list().map((status) => status.id),
    ENGINES.map((engine) => engine.id),
  );
});

/** Another app that has the first engine, or a Core ML one, beside this one's folder. */
async function withOther(t, put) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-models-other-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  const other = otherAppIn(root);
  const at = put(other);
  return { ...(await setUp(t, { otherApps: [other.app] })), at, other };
}
const withFirst = (t) => withOther(t, ({ putFile }) => putFile('first.gguf', FIRST));
const CORE_ML = 'fluidvoice-parakeet-v3';
const withCoreMl = (t) => withOther(t, ({ putModel }) => putModel('parakeet-tdt-0.6b-v3-coreml'));

test('a model that another app has is used where it is, and only the voice detector is downloaded', async (t) => {
  const { models, servers, at, folder, files } = await withFirst(t);
  const shared = { id: 'first', bytes: 200_000, totalBytes: 200_000, error: null, files: [{ path: at, bytes: 200_000 }] };
  assert.deepEqual(models.statusOf('first'), { ...shared, state: 'missing', sharedBy: { app: 'Another app', toDownload: 2_000 } });
  assert.equal(models.pathsOf('first'), null);
  const done = models.download('first');
  assert.equal(stateOf(models, 'first'), 'waiting');
  await done;
  assert.deepEqual(models.statusOf('first'), { ...shared, state: 'ready', sharedBy: { app: 'Another app', toDownload: 0 } });
  assert.deepEqual(models.pathsOf('first'), { detector: path.join(folder, 'dddddddd-detector.gguf'), engine: at });
  assert.deepEqual([files(), servers['first.gguf'].asked], [['dddddddd-detector.gguf'], []]);
});

test('one that no catalog has is in the list while the other app keeps it', async (t) => {
  const { models, at, folder } = await withCoreMl(t);
  assert.deepEqual(
    models.list().map(({ id }) => id),
    ['first', 'second', CORE_ML],
  );
  await models.download(CORE_ML);
  assert.deepEqual(models.pathsOf(CORE_ML), { detector: path.join(folder, 'dddddddd-detector.gguf'), engine: at });
  assert.deepEqual(models.statusOf(CORE_ML).files, [{ path: at, bytes: 50 }]);
  models.cancel(CORE_ML);
  fs.rmSync(at, { recursive: true });
  assert.deepEqual(
    models.list().map(({ id }) => id),
    ['first', 'second'],
  );
  assert.throws(() => models.statusOf(CORE_ML), /no dictation engine called/);
});

test('what another app keeps is never deleted', async (t) => {
  const { models, at, files } = await withFirst(t);
  await models.download('first');
  assert.throws(() => {
    models.remove('first');
  }, /Another app keeps this model: delete it there/);
  await models.download('second');
  models.remove('second');
  assert.deepEqual([fs.existsSync(at), files()], [true, ['dddddddd-detector.gguf']], 'and the detector stays for it');
});

test('an engine that is here is used from here, and leaves its place to the one of the other app', async (t) => {
  const { models, folder, other } = await withOther(t, () => null);
  await models.download('first');
  const at = other.putFile('first.gguf', FIRST);
  assert.deepEqual([models.pathsOf('first').engine, 'sharedBy' in models.statusOf('first')], [path.join(folder, 'aaaaaaaa-first.gguf'), false]);
  models.remove('first');
  assert.equal(models.pathsOf('first').engine, at);
});

test('a download that was begun gives way to the file of the other app, and its part is shown until then', async (t) => {
  const { models, folder, at, files } = await withFirst(t);
  const part = path.join(folder, 'aaaaaaaa-first.gguf.part');
  fs.writeFileSync(part, FIRST.subarray(0, 100));
  assert.deepEqual(models.statusOf('first').files, [
    { path: at, bytes: 200_000 },
    { path: part, bytes: 100 },
  ]);
  await models.download('first');
  assert.deepEqual(files(), ['dddddddd-detector.gguf']);
});

test('a model of another app that does not load is left alone, and is to be downloaded here', async (t) => {
  const { models, at, files } = await withFirst(t);
  await models.download('first');
  assert.equal(await models.isIntact('first'), true);
  const { state, error, sharedBy } = models.statusOf('first');
  assert.deepEqual([state, sharedBy, error.code], ['missing', undefined, 'failed']);
  assert.match(error.message, /The model of Another app did not load\. Download it here/);
  assert.equal(models.pathsOf('first'), null);
  assert.equal(await models.isIntact('first'), false, 'there is nothing to look at');
  await models.download('first');
  assert.deepEqual([stateOf(models, 'first'), fs.existsSync(at), files()], ['ready', true, ['aaaaaaaa-first.gguf', 'dddddddd-detector.gguf']]);
});

test('one that cannot be downloaded here is tried again when it is asked for', async (t) => {
  const { models } = await withCoreMl(t);
  await models.download(CORE_ML);
  await models.isIntact(CORE_ML);
  const { state, error, sharedBy } = models.statusOf(CORE_ML);
  assert.deepEqual([state, sharedBy], ['missing', { app: 'Another app', toDownload: 0 }]);
  assert.match(error.message, /Try again, or download it again in Another app/);
  await models.download(CORE_ML);
  assert.deepEqual([stateOf(models, CORE_ML), models.statusOf(CORE_ML).error], ['ready', null]);
});

test('a voice detector that went bad is not a fault of the other app', async (t) => {
  const { models, folder } = await withFirst(t);
  await models.download('first');
  fs.writeFileSync(path.join(folder, 'dddddddd-detector.gguf'), Buffer.alloc(DETECTOR.length));
  assert.equal(await models.isIntact('first'), false);
  assert.deepEqual([models.statusOf('first').error.code, models.statusOf('first').sharedBy.toDownload], ['damaged', 2_000]);
});

test('the download of the detector for a model of another app is cancelled as any other', async (t) => {
  const { models } = await withCoreMl(t);
  const done = models.download(CORE_ML);
  models.cancel(CORE_ML);
  await assert.rejects(done, { code: 'cancelled' });
  assert.deepEqual([stateOf(models, CORE_ML), models.statusOf(CORE_ML).error], ['missing', null]);
});

/** fetch, with the body in pieces of `size` bytes: how a download arrives is then the test's, not the network's. */
const inPieces = (size) => async (address, init) => {
  const real = await fetch(address, init);
  const bytes = new Uint8Array(await real.arrayBuffer());
  let at = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, at + size));
      at += size;
    },
  });
  return new Response(body, { status: real.status, headers: real.headers });
};

test('a step that leaves the percent as it was is not told', async (t) => {
  // 200,000 bytes in pieces of 100: 2,000 steps, and at most 101 percents to tell.
  const { models, changes } = await setUp(t, { fetchImpl: inPieces(100) });
  await models.download('first');
  assert.equal(stateOf(models, 'first'), 'ready');
  assert.ok(changes() < 300, String(changes()));
});

const TINY_FILES = ['cccccccc-languages.bin.gz', 'cccccccc-model.tzf.gz', 'cccccccc-voice.onnx.gz'];

test('an engine of several files is there once all of them are, and each has its place', async (t) => {
  const { models, files, folder } = await setUp(t, { isTiny: true });
  assert.deepEqual(models.statusOf('tiny'), { id: 'tiny', state: 'missing', bytes: 0, totalBytes: 215_000, error: null, files: [] });
  await models.download('tiny');
  assert.deepEqual(files(), [...TINY_FILES, 'dddddddd-detector.gguf']);
  const at = (name) => path.join(folder, name);
  assert.deepEqual(models.pathsOf('tiny'), { detector: at('dddddddd-detector.gguf'), engine: at('cccccccc-model.tzf.gz'), tinyAsr: { voice: at('cccccccc-voice.onnx.gz'), languages: at('cccccccc-languages.bin.gz') } });
  const { state, bytes, files: shown } = models.statusOf('tiny');
  assert.deepEqual([state, bytes, shown.map((file) => file.bytes)], ['ready', 215_000, [60_000, 3_000, 150_000]]);

  fs.rmSync(at('cccccccc-voice.onnx.gz'));
  assert.deepEqual([stateOf(models, 'tiny'), models.statusOf('tiny').bytes, models.pathsOf('tiny')], ['partial', 212_000, null]);
  await models.download('tiny');
  assert.equal(stateOf(models, 'tiny'), 'ready');
  models.remove('tiny');
  assert.deepEqual(files(), []);
});

test('a cancelled download leaves nothing of an engine of several files, not even those that came', async (t) => {
  const { models, servers, files } = await setUp(t, { isTiny: true });
  servers['languages.bin.gz'].behave.stallAfter = 50_000;
  const done = models.download('tiny').catch((err) => err.code);
  await until(() => models.statusOf('tiny').bytes > 65_000);
  models.cancel('tiny');
  assert.equal(await done, 'cancelled');
  assert.deepEqual([files(), stateOf(models, 'tiny')], [[], 'missing']);
});

test('a file beside the model that went bad is found and deleted, and asked for again', async (t) => {
  const { models, folder, files } = await setUp(t, { isTiny: true });
  await models.download('tiny');
  fs.writeFileSync(path.join(folder, 'cccccccc-voice.onnx.gz'), sampleBytes(3_000).fill(7));
  assert.equal(await models.isIntact('tiny'), false);
  assert.deepEqual([files().includes('cccccccc-voice.onnx.gz'), stateOf(models, 'tiny'), models.statusOf('tiny').error.code], [false, 'partial', 'damaged']);
});

test('an older version of an engine of several files goes with the new one', async (t) => {
  const { models, folder, files } = await setUp(t, { isTiny: true });
  fs.mkdirSync(folder, { recursive: true });
  for (const name of ['eeeeeeee-model.tzf.gz', 'eeeeeeee-voice.onnx.gz.part', 'mine.gz']) fs.writeFileSync(path.join(folder, name), 'old');
  await models.download('tiny');
  assert.deepEqual(files(), [...TINY_FILES, 'dddddddd-detector.gguf', 'mine.gz']);
});
