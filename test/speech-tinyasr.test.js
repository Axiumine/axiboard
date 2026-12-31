// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TinyASR as the process of the engine uses it: its files opened, a piece of audio in and its text out, and which
// language it is told. The program is a made-up one that keeps a memory of its own (speech-real.test.js has the real one).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

const { openTinyAsr } = require(srcPaths.file('src/main/speech/tinyasr'));
const { TINYASR_REV, tinyAsrProgram } = require(srcPaths.file('src/main/speech/tinyasr-program'));

const NEVER = new AbortController().signal;
const ERROR = 99;
/** The silence around what it is given: a fifth of a second. */
const QUIET = Array.from({ length: 3200 }, () => 0);

/**
 * The program as far as the app uses it. `pieces` are what it writes of an audio, `heard` the language it finds and how
 * sure it is; `refuses` names the call that fails and `mute` the language it writes nothing in. `seen` is what it was
 * given.
 */
function madeUp({ pieces = [[{ text: 'Ciao', start: 0, end: 1 }]], heard = () => ['it', 0.9], refuses = '', mute = '' } = {}) {
  const memory = { buffer: new ArrayBuffer(4096) };
  const seen = { files: [], languages: [], among: [], pushed: [], held: 0, freed: 0, voice: '' };
  let top = 16;
  const bytes = () => new Uint8Array(memory.buffer);
  const read = (at, length) => Buffer.from(bytes().slice(at, at + length)).toString();
  const text = (at) => read(at, bytes().indexOf(0, at) - at);
  const write = (at, value) => {
    bytes().set(Buffer.from(`${value}\0`), at);
    return at;
  };
  const take = (length) => {
    const at = top;
    top += Math.ceil((length + 1) / 16) * 16;
    // As the real one: a memory that grows is another buffer, and what looked at the old one sees nothing.
    if (top > memory.buffer.byteLength) memory.buffer = memory.buffer.transfer(top * 2);
    return at;
  };
  const refuse = (name, at, why) => {
    if (refuses !== name) return false;
    write(at, why);
    return true;
  };
  let left = [];
  const calls = {
    tinyasr_alloc: (length) => {
      seen.held += 1;
      return take(length);
    },
    tinyasr_dealloc: () => {
      seen.held -= 1;
    },
    tinyasr_load: (...given) => {
      const [model, modelLength, voice, voiceLength, why] = given;
      seen.files.push(read(model, modelLength), read(voice, voiceLength));
      return refuse('load', why, 'not a model') ? 0 : 1;
    },
    tinylid_load: (at, length) => {
      seen.files.push(read(at, length));
      return refuses === 'languages' ? 0 : 2;
    },
    tinylid_set_vad: (model, at, length) => {
      seen.voice = read(at, length);
      return refuses === 'voice' ? 1 : 0;
    },
    tinylid_detect: (...given) => {
      const [, , length, among, out, , sure] = given;
      seen.among.push(text(among));
      const [language, probability] = heard(length);
      if (language === null) return 0;
      write(out, language);
      new DataView(memory.buffer).setFloat32(sure, probability, true);
      return 1;
    },
    tinyasr_file_new: (models, language, beam, why) => {
      seen.languages.push(text(language));
      if (refuse('file', why, 'no such language')) return 0;
      left = text(language) === mute ? [] : [...pieces];
      return 3;
    },
    tinyasr_file_push: (file, at, length) => {
      seen.pushed.push([...new Float32Array(memory.buffer.slice(at, at + length * 4))]);
    },
    tinyasr_file_finish: () => 0,
    tinyasr_file_next: () => {
      const next = left.shift();
      if (next === undefined) return 0;
      if (next === ERROR) throw new Error('unreachable');
      const written = typeof next === 'string' ? next : JSON.stringify(next);
      return write(take(written.length + 1), written);
    },
    tinyasr_file_free: () => {
      seen.freed += 1;
    },
    tinyasr_lang_count: () => 2,
    tinyasr_lang: (models, index) => write(take(8), ['it', 'en'][index]),
  };
  return { seen, exports: { memory, ...calls }, memory };
}

/** The files on the disk, as they are downloaded, and TinyASR opened with them. */
function setUp(t, { usual, ...options } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-tinyasr-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const put = (name, bytes) => {
    fs.writeFileSync(path.join(folder, name), bytes);
    return path.join(folder, name);
  };
  const files = { program: put('tinyasr.wasm', 'program'), model: put('model.gz', gzipSync('the model')), voice: put('voice.gz', gzipSync('the voice')), languages: put('languages.gz', gzipSync('the languages')), ...(usual && { usual }) };
  const made = [];
  const started = [];
  const start = async (bytes) => {
    started.push(Buffer.from(bytes).toString());
    made.push(madeUp(options));
    return made.at(-1).exports;
  };
  return { files, made, started, open: () => openTinyAsr(files, start) };
}

const say = (engine, request = {}, samples = Float32Array.of(0, 0.5)) => engine.transcribe(samples, { vocabulary: ['Axiboard'], signal: NEVER, ...request });

test('its files are opened once, whole, and what it was given of them is given back', async (t) => {
  const { open, made, started } = setUp(t);
  const engine = await open();
  assert.deepEqual(started, ['program']);
  assert.deepEqual([made[0].seen.files, made[0].seen.voice, made[0].seen.held], [['the model', 'the voice', 'the languages'], 'the voice', 0]);
  await say(engine, { language: 'it' });
  await say(engine, { language: 'it' });
  assert.equal(started.length, 1);
});

test('a piece of audio becomes its text, in the language it is told', async (t) => {
  const words = [
    [{ text: 'Apri' }, { text: 'il' }],
    [{ text: 'piano' }, { text: '.', join: true }],
  ];
  const { open, made } = setUp(t, { pieces: words });
  const engine = await open();
  assert.equal(await say(engine, { language: 'en' }), 'Apri il piano.');
  const [{ seen }] = made;
  assert.deepEqual([seen.languages, seen.pushed, seen.among, seen.held, seen.freed], [['en'], [[...QUIET, 0, 0.5, ...QUIET]], [], 0, 1]);
});

test('audio larger than its memory is heard whole, and so is a part of a longer one', async (t) => {
  const { open, made } = setUp(t);
  const engine = await open();
  const long = Float32Array.from({ length: 5000 }, (_, at) => at % 2);
  await say(engine, { language: 'it' }, long);
  await say(engine, { language: 'it' }, long.subarray(1, 3));
  assert.deepEqual(made[0].seen.pushed, [
    [...QUIET, ...long, ...QUIET],
    [...QUIET, 1, 0, ...QUIET],
  ]);
});

test('without a language it finds which of its own is spoken', async (t) => {
  const { open, made } = setUp(t, { heard: () => ['en', 0.8], usual: 'it' });
  await say(await open());
  assert.deepEqual([made[0].seen.among, made[0].seen.languages], [['it,en'], ['en']]);
});

test('when it is not sure of the language, it is the last one it was sure of, or else the usual one', async (t) => {
  const found = [
    ['en', 0.1],
    ['en', 0.7],
    ['it', 0.2],
    [null, 0],
  ];
  const { open, made } = setUp(t, { heard: () => found.shift(), usual: 'it' });
  const engine = await open();
  for (let turn = 0; turn < 4; turn += 1) await say(engine);
  assert.deepEqual(made[0].seen.languages, ['it', 'en', 'en', 'en']);
});

test('a language it was not sure of and that gives no word is tried again as the one it found', async (t) => {
  const { open, made } = setUp(t, { heard: () => ['en', 0.1], usual: 'it', mute: 'it' });
  const engine = await open();
  assert.equal(await say(engine), 'Ciao');
  assert.equal(await say(engine, { language: 'it' }), '', 'the one that was chosen is the only one');
  const { languages, held, freed } = made[0].seen;
  assert.deepEqual([languages, held, freed], [['it', 'en', 'it'], 0, 3]);
});

test('where the language it found is the usual one, a silence is asked once', async (t) => {
  const { open, made } = setUp(t, { heard: () => ['it', 0.1], usual: 'it', mute: 'it' });
  assert.equal(await say(await open()), '');
  assert.deepEqual(made[0].seen.languages, ['it']);
});

test('a dictation that is dropped is not tried in another language', async (t) => {
  const { open, made } = setUp(t, { heard: () => ['en', 0.1], usual: 'it' });
  const engine = await open();
  const dropped = new AbortController();
  const text = say(engine, { signal: dropped.signal });
  dropped.abort();
  assert.equal(await text, '');
  assert.deepEqual(made[0].seen.languages, ['it']);
});

test('with no usual language it takes the likeliest, and with nothing found the first it has', async (t) => {
  const found = [
    ['en', 0.1],
    [null, 0],
  ];
  const { open, made } = setUp(t, { heard: () => found.shift() });
  const engine = await open();
  await say(engine);
  await say(engine);
  assert.deepEqual(made[0].seen.languages, ['en', 'it']);
});

test('a dictation that is dropped stops between one piece of text and the next', async (t) => {
  const { open, made } = setUp(t, { pieces: [[{ text: 'uno' }], [{ text: 'due' }]] });
  const engine = await open();
  const dropped = new AbortController();
  const text = say(engine, { language: 'it', signal: dropped.signal });
  dropped.abort();
  assert.equal(await text, '');
  assert.equal(made[0].seen.freed, 1);
});

test('a failure is told, and the next piece starts it again: a program that failed is not used twice', async (t) => {
  const { open, started, made } = setUp(t, { pieces: [ERROR] });
  const engine = await open();
  await assert.rejects(say(engine, { language: 'it' }), /unreachable/);
  assert.equal(started.length, 1);
  await assert.rejects(say(engine, { language: 'it' }), /unreachable/);
  assert.deepEqual([started.length, made[1].seen.files.length], [2, 3]);
});

test('an answer that is not a list of words counts for nothing', async (t) => {
  const { open } = setUp(t, { pieces: ['{}', '[1, {"text": 2}, {"text": "sì"}]'] });
  assert.equal(await say(await open(), { language: 'it' }), 'sì');
});

test('what does not load says why', async (t) => {
  for (const [refuses, why] of [
    ['load', /not a model/],
    ['languages', /The languages of TinyASR do not load/],
    ['voice', /The languages of TinyASR do not load/],
  ])
    await assert.rejects(setUp(t, { refuses }).open(), why);
  await assert.rejects(say(await setUp(t, { refuses: 'file' }).open(), { language: 'xx' }), /no such language/);
});

test('a file that is no program, or another one, is refused', async (t) => {
  const { files } = setUp(t);
  await assert.rejects(openTinyAsr(files), /WebAssembly/);
  await assert.rejects(
    openTinyAsr(files, async () => ({ memory: {} })),
    /Not the TinyASR this app is made for/,
  );
});

test('a real program is started with the clock it asks for', async (t) => {
  const { files } = setUp(t);
  // (module (import "env" "now" (func (result f64))) (memory (export "memory") 1))
  const header = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  const sections = [
    [0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7c],
    [0x02, 0x0b, 0x01, 0x03, 0x65, 0x6e, 0x76, 0x03, 0x6e, 0x6f, 0x77, 0x00, 0x00],
    [0x05, 0x03, 0x01, 0x00, 0x01],
    [0x07, 0x0a, 0x01, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00],
  ];
  fs.writeFileSync(files.program, Uint8Array.from([...header, ...sections.flat()]));
  await assert.rejects(openTinyAsr(files), /Not the TinyASR this app is made for/);
});

test('the program is the packed one, or the one compiled beside the sources, or none', () => {
  const packed = path.join('/app', 'bin', 'tinyasr.wasm');
  const beside = path.join('/code', 'build', 'tinyasr.wasm');
  const find = (there, resourcesPath = '/app') => tinyAsrProgram({ resourcesPath: resourcesPath ?? undefined, compiled: beside, exists: (file) => there.includes(file) });
  assert.equal(find([packed, beside]), packed);
  assert.equal(find([beside]), beside);
  assert.equal(find([packed, beside], null), beside);
  assert.equal(find([]), null);
  assert.match(TINYASR_REV, /^[0-9a-f]{40}$/);
});
