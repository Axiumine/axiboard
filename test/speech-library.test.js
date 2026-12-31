// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one module that speaks to transcribe-cpp, with a made-up library in its place (speech-real.test.js has the real one).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { openNative, speechLibrary } = require(srcPaths.file('src/main/speech/library'));
const { speechLibraryFile, speechLibraryPackage } = require(srcPaths.file('src/main/speech/library-file'));
const { speechTarget } = require('../scripts/after-pack-speech');

class OutputTruncated extends Error {
  constructor(partialResult) {
    super('it began to repeat itself');
    this.partialResult = partialResult;
  }
}

/** transcribe-cpp as far as the app uses it: `devices` of the computer, and what a run answers. */
function madeUp({ devices = ['cpu'], run = async () => ({ text: ' Ciao. ' }), vocabulary = true, folder = path.join('/apps', 'app.asar', 'node_modules', 'native') } = {}) {
  const seen = { freed: 0, opened: 0, started: 0, loads: [], runs: [], sessions: [] };
  const library = {
    OutputTruncated,
    artifactDir: () => folder,
    initialize: async () => {
      seen.started += 1;
    },
    getAvailableBackendsAsync: async () => devices.map((deviceType) => ({ deviceType })),
    TranscribeModel: {
      load: async (file, options) => {
        seen.loads.push([file, options]);
        return {
          supports: (feature) => feature === 'vocabulary' && vocabulary,
          createSession: (given) => {
            seen.sessions.push(given);
            return {
              run: async (samples, asked) => {
                seen.runs.push([samples, asked]);
                return run(samples, asked);
              },
            };
          },
          createVadSession: (given) => {
            seen.sessions.push(given);
            return {
              streamFeed: async (samples) => ({ probs: [samples.length] }),
              dispose: () => {
                seen.freed += 1;
              },
            };
          },
        };
      },
    },
  };
  const env = {};
  const open = async () => {
    seen.opened += 1;
    return library;
  };
  return { seen, env, make: (over = {}) => speechLibrary({ open, env, platform: 'darwin', cores: 10, ...over }) };
}

const FILES = { engine: '/models/engine.gguf', detector: '/models/detector.gguf' };

test('the library npm installed is the one the app is made for, and nothing else passes for it', async () => {
  assert.equal(typeof (await openNative()).initialize, 'function');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-library-'));
  const other = path.join(folder, 'other.mjs');
  fs.writeFileSync(other, 'export default { __esModule: true, initialize() {} };\n');
  try {
    await assert.rejects(openNative(pathToFileURL(other).href), /Not the speech library this app is made for/);
    await assert.rejects(openNative(pathToFileURL(path.join(folder, 'gone.mjs')).href), /Cannot find module/);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('nothing of the library is opened before it is needed, and it is started once', async () => {
  const { make, seen } = madeUp();
  const speech = make();
  assert.equal(seen.opened, 0);
  await Promise.all([speech.hasGpu(), speech.hasGpu(), speech.load(FILES)]);
  assert.deepEqual([seen.opened, seen.started], [1, 1]);
});

test('in a packed app the native library is the one outside the archive, which the system can open', async () => {
  for (const [platform, name] of [
    ['darwin', 'libtranscribe.dylib'],
    ['linux', 'libtranscribe.so'],
    ['win32', 'transcribe.dll'],
  ]) {
    const { make, env } = madeUp();
    await make({ platform }).hasGpu();
    assert.equal(env.TRANSCRIBE_LIBRARY, path.join('/apps', 'app.asar.unpacked', 'node_modules', 'native', name));
  }
});

test('from the sources it is where npm put it, and a path given on purpose stays', async () => {
  const sources = madeUp({ folder: path.join('/code', 'node_modules', 'native') });
  await sources.make().hasGpu();
  assert.equal(sources.env.TRANSCRIBE_LIBRARY, path.join('/code', 'node_modules', 'native', 'libtranscribe.dylib'));
  const given = madeUp({ folder: path.join('/code', 'node_modules', 'native') });
  given.env.TRANSCRIBE_LIBRARY = '/mine/libtranscribe.dylib';
  await given.make().hasGpu();
  assert.equal(given.env.TRANSCRIBE_LIBRARY, '/mine/libtranscribe.dylib');
});

test('a packed app opens its own library, whatever the environment says', async () => {
  const { make, env } = madeUp();
  env.TRANSCRIBE_LIBRARY = '/tmp/not-ours.dylib';
  await make().hasGpu();
  assert.equal(env.TRANSCRIBE_LIBRARY, path.join('/apps', 'app.asar.unpacked', 'node_modules', 'native', 'libtranscribe.dylib'));
});

test('only a graphics card of its own counts as one: the one inside a processor is as slow as it', async () => {
  assert.equal(
    await madeUp({ devices: ['cpu', 'gpu'] })
      .make()
      .hasGpu(),
    true,
  );
  assert.equal(
    await madeUp({ devices: ['cpu', 'igpu', 'accel'] })
      .make()
      .hasGpu(),
    false,
  );
});

test('the models are loaded on the graphics card when there is one, else on the processor', async () => {
  const withCard = madeUp({ devices: ['gpu'] });
  await withCard.make().load(FILES);
  assert.deepEqual(withCard.seen.loads, [
    ['/models/detector.gguf', { backend: 'cpu' }],
    ['/models/engine.gguf', { backend: 'auto' }],
  ]);
  const without = madeUp({ devices: ['igpu'] });
  await without.make().load(FILES);
  assert.deepEqual(without.seen.loads[1], ['/models/engine.gguf', { backend: 'cpu' }]);
});

test('the engine never takes more than four cores, nor more than there are', async () => {
  const many = madeUp();
  await many.make().load(FILES);
  assert.deepEqual(many.seen.sessions, [{ nThreads: 4 }]);
  const few = madeUp();
  await few.make({ cores: 2 }).load(FILES);
  assert.deepEqual(few.seen.sessions, [{ nThreads: 2 }]);
});

test('a piece becomes its text, with the language and the words the engine is told', async () => {
  const { make, seen } = madeUp();
  const models = await make().load(FILES);
  const samples = new Float32Array(10);
  const { signal } = new AbortController();
  assert.equal(await models.transcribe(samples, { language: 'it', vocabulary: ['Codex'], signal }), 'Ciao.');
  assert.equal(seen.runs[0][0], samples);
  assert.deepEqual(seen.runs[0][1], { timestamps: 'none', language: 'it', vocabulary: ['Codex'], signal });
});

test('an engine that takes no language or no words is not told any', async () => {
  const { make, seen } = madeUp({ vocabulary: false });
  const models = await make().load(FILES);
  const { signal } = new AbortController();
  await models.transcribe(new Float32Array(10), { vocabulary: ['Codex'], signal });
  assert.deepEqual(seen.runs[0][1], { timestamps: 'none', signal });
});

test('an engine that began to repeat itself gives what it had written before', async () => {
  const answering = async (partial) => {
    const models = await madeUp({
      run: async () => {
        throw new OutputTruncated(partial);
      },
    })
      .make()
      .load(FILES);
    return models.transcribe(new Float32Array(10), { vocabulary: [], signal: new AbortController().signal });
  };
  assert.equal(await answering({ text: 'fin qui ' }), 'fin qui');
  assert.equal(await answering(undefined), '');
});

test('any other error is told as it is', async () => {
  const models = await madeUp({
    run: async () => {
      throw new Error('out of memory');
    },
  })
    .make()
    .load(FILES);
  await assert.rejects(models.transcribe(new Float32Array(10), { vocabulary: [], signal: new AbortController().signal }), /out of memory/);
});

test('each microphone has a voice detector of its own', async () => {
  const { make, seen } = madeUp();
  const models = await make().load(FILES);
  const first = models.detector();
  assert.deepEqual(await first.probabilities(new Float32Array(512)), [512]);
  models.detector();
  assert.equal(seen.freed, 0);
  first.dispose();
  assert.equal(seen.freed, 1);
  assert.deepEqual(seen.sessions.slice(1), [{ nThreads: 1 }, { nThreads: 1 }]);
});

test('where the library is, for each computer it is made for, without opening it', () => {
  const inApp = (name) => path.join('/apps', 'app.asar', 'node_modules', name);
  assert.equal(speechLibraryFile({ platform: 'darwin', arch: 'arm64' }, inApp), path.join('/apps', 'app.asar.unpacked', 'node_modules', '@transcribe-cpp', 'darwin-arm64-metal', 'libtranscribe.dylib'));
  assert.equal(speechLibraryFile({ platform: 'win32', arch: 'x64' }, inApp), path.join('/apps', 'app.asar.unpacked', 'node_modules', '@transcribe-cpp', 'win32-x64-cpu-vulkan', 'transcribe.dll'));
  assert.equal(speechLibraryFile({ platform: 'win32', arch: 'arm64' }, inApp), null);
  assert.equal(
    speechLibraryFile({ platform: 'linux', arch: 'x64' }, () => {
      throw new Error('Cannot find module');
    }),
    null,
    'npm did not bring it',
  );
  for (const [platform, arch] of [
    ['darwin', 'arm64'],
    ['linux', 'arm64'],
    ['linux', 'x64'],
    ['win32', 'x64'],
    ['win32', 'arm64'],
    ['darwin', 'x64'],
  ]) {
    const target = speechTarget(platform, arch);
    assert.equal(speechLibraryPackage(platform, arch), target && `@transcribe-cpp/${target.library}`, 'the one the build looks for');
  }
});

test('a Core ML model is run by its program, in pieces it can take, and the voice is found by the library', async () => {
  const { make, seen } = madeUp();
  const started = [];
  const program = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), {
      write: () => {
        program.stdout.emit('data', '{"text":"Ciao."}\n');
      },
    }),
    stdout: Object.assign(new EventEmitter(), { setEncoding: () => program.stdout }),
  });
  const startCoreMl = (...args) => {
    started.push(args);
    queueMicrotask(() => {
      program.stdout.emit('data', '{"ready":"yes"}\n');
    });
    return program;
  };
  const models = await make({ startCoreMl }).load({ ...FILES, engine: '/models/parakeet', program: '/app/axiboard-speech' });
  assert.deepEqual([started, seen.loads], [[['/app/axiboard-speech', '/models/parakeet']], [['/models/detector.gguf', { backend: 'cpu' }]]]);
  assert.equal(await models.transcribe(new Float32Array(10), { vocabulary: [], signal: new AbortController().signal }), 'Ciao.');
  assert.equal(models.most, 240_000);
  assert.deepEqual(await models.detector().probabilities(new Float32Array(3)), [3]);
  assert.equal((await make().load(FILES)).most, undefined);
});

test('TinyASR writes with its own program, and the voice is found by the library all the same', async () => {
  const { make, seen } = madeUp();
  const asked = [];
  const openTinyAsr = async (files) => {
    asked.push(files);
    return { transcribe: async () => 'Ciao.' };
  };
  const tinyAsr = { program: '/app/tinyasr.wasm', voice: '/models/voice.gz', languages: '/models/languages.gz', usual: 'it' };
  const models = await make({ openTinyAsr }).load({ ...FILES, engine: '/models/tiny.gz', tinyAsr });
  assert.deepEqual([asked, seen.loads], [[{ ...tinyAsr, model: '/models/tiny.gz' }], [['/models/detector.gguf', { backend: 'cpu' }]]]);
  assert.equal(await models.transcribe(new Float32Array(10), { vocabulary: [], signal: new AbortController().signal }), 'Ciao.');
  assert.deepEqual(await models.detector().probabilities(new Float32Array(3)), [3]);
});
