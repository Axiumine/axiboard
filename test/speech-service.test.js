// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation as the rest of the app uses it: the engines to show and download, and a microphone to open, feed and close.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { otherAppIn } = require('../testing/other-app-fakes');
const { FakeChild } = require('../testing/speech-fakes');
const { ENGINES, ownFilesOf, storedName, VOICE_DETECTOR } = require(srcPaths.file('src/main/speech/catalog'));
const { createSpeech } = require(srcPaths.file('src/main/speech/service'));

const [QWEN, PARAKEET] = ENGINES;
const TINY = ENGINES.find(({ tinyAsr }) => tinyAsr);
const TINY_PROGRAM = '/app/tinyasr.wasm';
const V3 = 'fluidvoice-parakeet-v3';
const withV3 = ({ putModel }) => {
  putModel('parakeet-tdt-0.6b-v3-coreml');
};
const tick = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Without `tinyAsrProgram` there is no TinyASR, and who chose no engine has the best one for the computer. */
function setUp(t, { gpu = true, chosen = null, installed = [QWEN, PARAKEET], platform = 'darwin', arch = 'arm64', language = 'it', projects = ['Girasole'], other = () => {}, coreMlProgram = '/app/axiboard-speech', tinyAsrProgram = null, systemLanguage = 'it' } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-service-'));
  t.after(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const models = path.join(dataDir, 'speech-models');
  fs.mkdirSync(models);
  // Files of the right size and nothing in them: they take no room on the disk.
  const put = (file) => {
    const at = path.join(models, storedName(file));
    fs.writeFileSync(at, '');
    fs.truncateSync(at, file.bytes);
  };
  for (const engine of installed) for (const file of [VOICE_DETECTOR, ...ownFilesOf(engine)]) put(file);
  const beside = otherAppIn(path.join(dataDir, 'other'));
  other(beside);
  const children = [];
  const forks = [];
  const settings = { chosen, language };
  let changes = 0;
  const speech = createSpeech({
    dataDir,
    platform,
    arch,
    otherApps: [beside.app],
    coreMlProgram,
    tinyAsrProgram,
    systemLanguage: () => systemLanguage,
    preparedModels: path.join(dataDir, 'prepared'),
    utilityProcess: {
      fork: (...args) => {
        const child = new FakeChild();
        const post = child.postMessage.bind(child);
        child.postMessage = (message) => {
          post(message);
          if (message.type === 'probe')
            queueMicrotask(() => {
              child.answer(gpu === null ? { type: 'unusable', message: 'no library' } : { type: 'probed', gpu });
            });
        };
        children.push(child);
        forks.push(args);
        return child;
      },
    },
    fetchImpl: async () => {
      throw new Error('no network in the tests');
    },
    chosenEngine: () => settings.chosen,
    language: () => settings.language,
    projectNames: () => projects,
    onChange: () => {
      changes += 1;
    },
  });
  t.after(() => {
    speech.dispose();
  });
  const open = (mode = 'dictation') => {
    const events = [];
    return {
      events,
      microphone: speech.open({
        mode,
        onEvent: (event) => {
          events.push(event);
        },
      }),
    };
  };
  return { speech, children, forks, settings, models, open, beside, changes: () => changes, sent: (type) => children.flatMap((child) => child.sent).filter((message) => message.type === type) };
}

test('dictation is opened, fed and closed, and its close brings the text', async (t) => {
  const { open, children, sent, forks } = setUp(t);
  const { microphone, events } = open();
  microphone.push(Float32Array.of(0, 0.5));
  const text = microphone.close();
  await tick();
  const [child] = children;
  assert.deepEqual(child.types(), ['probe', 'load', 'open', 'audio', 'close']);
  assert.match(sent('load')[0].engine, /Qwen3-ASR/);
  assert.match(sent('load')[0].detector, /silero/);
  const [{ stream, language, mode, vocabulary }] = sent('open');
  assert.deepEqual([mode, language, vocabulary.at(0), vocabulary.at(-1)], ['dictation', 'it', 'Axiboard', 'Girasole']);
  child.answer({ type: 'voice', stream, speaking: true });
  child.answer({ type: 'text', stream, text: 'Apri il piano', from: 0 });
  child.answer({ type: 'closed', stream, text: 'Apri il piano' });
  assert.equal(await text, 'Apri il piano');
  assert.deepEqual(events, [
    { type: 'voice', speaking: true },
    { type: 'text', text: 'Apri il piano', startedAt: events[1].startedAt },
  ]);
  const [[file, args, options]] = forks;
  assert.match(file, /speech-engine\.(ts|js)$/);
  assert.deepEqual([args, options], [[], { serviceName: 'Axiboard Dictation', stdio: 'ignore' }]);
});

test('audio may come as the whole numbers a phone records', async (t) => {
  const { open, sent } = setUp(t);
  const { microphone } = open();
  microphone.push(Int16Array.of(0, 16384, -32768));
  await tick();
  assert.deepEqual(sent('audio')[0].samples, Float32Array.of(0, 0.5, -1));
});

test('always listening, a call is told with what was said after the name', async (t) => {
  const { open, children, sent } = setUp(t);
  const { events } = open('calls');
  await tick();
  const [{ stream, mode }] = sent('open');
  assert.equal(mode, 'calls');
  children[0].answer({ type: 'called', stream, text: 'fermati', from: 0 });
  assert.deepEqual(events, [{ type: 'called', text: 'fermati', startedAt: events[0].startedAt }]);
});

test('without a graphics card the engine is the one made for it, and it is told no language', async (t) => {
  const { open, sent } = setUp(t, { gpu: false });
  open();
  await tick();
  assert.match(sent('load')[0].engine, /parakeet-ultra/);
  assert.equal('language' in sent('open')[0], false);
});

test('the engine the user chose is taken without asking about the graphics card', async (t) => {
  const { open, sent, settings, children } = setUp(t, { chosen: PARAKEET.id });
  open();
  await tick();
  assert.deepEqual(sent('probe'), []);
  assert.match(sent('load')[0].engine, /parakeet-ultra/);
  settings.chosen = QWEN.id;
  open();
  await tick();
  assert.equal(children[0].killed, true);
  assert.match(sent('load')[1].engine, /Qwen3-ASR/);
});

test('an engine that is not on the computer is told at once, to whoever opened and to whoever closes', async (t) => {
  const { open, sent } = setUp(t, { installed: [] });
  const { microphone, events } = open();
  microphone.push(new Float32Array(10));
  await assert.rejects(microphone.close(), { code: 'no-model', message: /Qwen3-ASR 1.7B is not on this computer/ });
  assert.deepEqual(
    events.map(({ type, code }) => [type, code]),
    [['failed', 'no-model']],
  );
  assert.deepEqual(sent('load'), []);
});

test('an engine that falls ends the dictation, and the next one works', async (t) => {
  const { open, children, sent } = setUp(t);
  const { microphone, events } = open();
  const text = microphone.close();
  await tick();
  children[0].answer({ type: 'loaded' });
  children[0].exit(139);
  await assert.rejects(text, { code: 'engine-failed' });
  assert.deepEqual(events, [{ type: 'failed', code: 'engine-failed', message: 'The dictation engine stopped' }]);
  await assert.rejects(microphone.close(), { code: 'engine-failed' });
  open();
  await tick();
  assert.equal(children.length, 2);
  assert.equal(sent('open').length, 2);
});

test('a dictation that is cancelled says nothing more, before it began and after', async (t) => {
  const { open, children, sent } = setUp(t);
  const early = open();
  early.microphone.cancel();
  await tick();
  assert.deepEqual(
    sent('drop').map((message) => message.stream),
    [1],
  );
  const { microphone, events } = open();
  await tick();
  microphone.cancel();
  await tick();
  children[0].answer({ type: 'loaded' });
  children[0].answer({ type: 'text', stream: 2, text: 'tardi', from: 0 });
  assert.deepEqual(events, []);
  await assert.rejects(microphone.close(), { code: 'cancelled' });
});

test('a dictation cancelled while its text is awaited does not leave the wait open', async (t) => {
  const { open } = setUp(t);
  const { microphone } = open();
  const text = microphone.close();
  await tick();
  microphone.cancel();
  await assert.rejects(text, { code: 'cancelled' });
});

test('the list has what to show of each engine, and which one is in use', async (t) => {
  const { speech, settings } = setUp(t, { installed: [PARAKEET], tinyAsrProgram: TINY_PROGRAM });
  const { unavailable, engines } = await speech.status();
  assert.equal(unavailable, null);
  assert.deepEqual(
    engines.map((engine) => [engine.id, engine.state, engine.isBest, engine.isSuggested, engine.isUsed]),
    [
      [QWEN.id, 'missing', true, false, false],
      [PARAKEET.id, 'ready', false, false, false],
      ['nemotron-3.5-asr', 'missing', false, false, false],
      [TINY.id, 'missing', false, true, true],
    ],
  );
  assert.equal(engines[0].name, 'Qwen3-ASR 1.7B');
  assert.equal(engines[0].license.name, 'Apache-2.0');
  settings.chosen = PARAKEET.id;
  assert.deepEqual(
    (await speech.status()).engines.map((engine) => engine.isUsed),
    [false, true, false, false],
  );
  [settings.chosen, settings.language] = [null, 'de'];
  assert.deepEqual(
    (await speech.status()).engines.map(({ isBest, isSuggested, isUsed }) => [isBest, isSuggested, isUsed]),
    [
      [true, false, true],
      [false, false, false],
      [false, false, false],
      [false, false, false],
    ],
    'TinyASR does not write German',
  );
});

test('who chose no engine gets TinyASR at the first dictation, whatever other models are there', async (t) => {
  const { speech, settings, sent, open, forks } = setUp(t, { tinyAsrProgram: TINY_PROGRAM, other: withV3 });
  const first = { id: TINY.id, name: 'TinyASR', bytes: [VOICE_DETECTOR, ...ownFilesOf(TINY)].reduce((sum, { bytes }) => sum + bytes, 0) };
  assert.deepEqual([speech.atRest().used, speech.atRest().first, await speech.engineState()], [TINY.id, first, 'missing']);
  settings.language = null;
  assert.deepEqual(speech.atRest().first, first, 'the computer speaks Italian');
  settings.language = 'de';
  assert.deepEqual([speech.atRest().used, speech.atRest().first], [QWEN.id, null], 'it does not write German');
  [settings.chosen, settings.language] = [PARAKEET.id, 'it'];
  assert.deepEqual([speech.atRest().used, speech.atRest().first], [PARAKEET.id, null]);
  settings.chosen = 'gone';
  assert.deepEqual(speech.atRest().first, first);
  assert.deepEqual([forks.length, sent('probe')], [0, []], 'nothing is started to say so');
  await assert.rejects(open().microphone.close(), { code: 'no-model', message: /TinyASR is not on this computer/ });
});

test('no engine is offered first when it is there already, nor where none is made for the computer', async (t) => {
  const there = setUp(t, { installed: [TINY], tinyAsrProgram: TINY_PROGRAM });
  assert.deepEqual([there.speech.atRest().first, await there.speech.engineState()], [null, 'ready']);
  assert.equal(setUp(t, { platform: 'win32', arch: 'arm64', tinyAsrProgram: TINY_PROGRAM }).speech.atRest().first, null);
  assert.equal(setUp(t).speech.atRest().first, null, 'an app without what runs it');
});

test('on Windows for Arm there is no dictation, and nothing is started to find it out', async (t) => {
  const { speech, open, children } = setUp(t, { platform: 'win32' });
  assert.deepEqual(await speech.status(), { unavailable: 'There is no dictation engine for Windows on Arm', engines: [], detector: null, prepared: null });
  const { microphone } = open();
  await assert.rejects(microphone.close(), { code: 'unavailable' });
  await speech.warmUp();
  assert.deepEqual(children, []);
});

test('where the library does not open the list says why, and on Windows what to install', async (t) => {
  const mac = await setUp(t, { gpu: null }).speech.status();
  assert.deepEqual(mac, { unavailable: 'The dictation engine does not start on this computer: no library', engines: [], detector: null, prepared: null });
  const windows = await setUp(t, { gpu: null, platform: 'win32', arch: 'x64' }).speech.status();
  assert.match(windows.unavailable, /Microsoft Visual C\+\+ Redistributable.*https:\/\/aka\.ms\/vs\/17\/release\/vc_redist\.x64\.exe/);
});

test('the models are loaded ahead when the voice is turned on, if they are there', async (t) => {
  const there = setUp(t);
  await there.speech.warmUp();
  assert.equal(there.sent('load').length, 1);
  const missing = setUp(t, { installed: [] });
  await missing.speech.warmUp();
  assert.equal(missing.sent('load').length, 0);
});

test('an engine is deleted only once its process is gone', async (t) => {
  const { speech, open, children, models } = setUp(t);
  open();
  await tick();
  await speech.remove(PARAKEET.id);
  assert.equal(children[0].killed, false);
  await speech.remove(QWEN.id);
  assert.equal(children[0].killed, true);
  assert.deepEqual(fs.readdirSync(models), []);
});

test('an engine that does not load is checked, and a damaged one is to be downloaded again', async (t) => {
  const small = { ...PARAKEET.file };
  const { speech, open, children, models, changes } = setUp(t, { chosen: PARAKEET.id });
  open();
  await tick();
  children[0].answer({ type: 'unusable', message: 'not a model' });
  while (fs.existsSync(path.join(models, storedName(small))))
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  while (changes() === 0) await tick();
  const status = (await speech.status()).engines.find((engine) => engine.id === PARAKEET.id);
  assert.equal(status.error.code, 'damaged');
  assert.notEqual(status.state, 'ready');
});

test('an engine that does not load and cannot be read to be checked is left where it is, and that is said', async (t) => {
  const warned = [];
  t.mock.method(console, 'warn', (line) => warned.push(line));
  t.mock.method(fs, 'createReadStream', () => {
    throw new Error('EIO: i/o error, read');
  });
  const { open, children, models } = setUp(t, { chosen: PARAKEET.id });
  open();
  await tick();
  children[0].answer({ type: 'unusable', message: 'not a model' });
  while (warned.length === 0) await tick();
  assert.deepEqual(warned, ['[speech] could not check the engine: EIO: i/o error, read']);
  assert.ok(fs.existsSync(path.join(models, storedName(PARAKEET.file))));
});

test('downloads go through, and are cancelled', async (t) => {
  const { speech, changes } = setUp(t, { installed: [] });
  const download = speech.download(PARAKEET.id);
  await assert.rejects(download, { code: 'offline' });
  assert.ok(changes() > 0);
  speech.cancelDownload(PARAKEET.id);
  assert.equal((await speech.status()).engines[1].error, null);
});

test('it is ready when the engine of the next dictation is downloaded, and no process is started to say it is not', async (t) => {
  const none = setUp(t, { installed: [] });
  assert.equal(await none.speech.isReady(), false);
  assert.equal(none.children.length, 0);
  assert.equal(await setUp(t).speech.isReady(), true);
  assert.equal(await setUp(t, { chosen: PARAKEET.id, installed: [QWEN] }).speech.isReady(), false);
  assert.equal(await setUp(t, { platform: 'win32', arch: 'arm64' }).speech.isReady(), false);
  assert.equal(await setUp(t, { gpu: null }).speech.isReady(), false, 'the library does not open here');
});

test('an engine that is not there is told apart from one that nobody can tell yet', async (t) => {
  assert.equal(await setUp(t, { installed: [] }).speech.engineState(), 'missing');
  assert.equal(await setUp(t).speech.engineState(), 'ready');
  assert.equal(await setUp(t, { chosen: PARAKEET.id, installed: [QWEN] }).speech.engineState(), 'missing');
  assert.equal(await setUp(t, { gpu: null }).speech.engineState(), 'unknown', 'the library does not say which one is for this computer');
});

test('who only looks is told what is on the disk and which engine is used, and no process is started for it', (t) => {
  const { speech, forks, settings } = setUp(t, { installed: [PARAKEET] });
  const states = ({ engines }) => Object.fromEntries(engines.map(({ id, state }) => [id, state]));
  const mac = speech.atRest();
  assert.deepEqual([mac.used, states(mac)[QWEN.id], states(mac)[PARAKEET.id], mac.engines[0].name], [QWEN.id, 'missing', 'ready', QWEN.name]);
  settings.chosen = PARAKEET.id;
  assert.equal(speech.atRest().used, PARAKEET.id);
  const elsewhere = setUp(t, { platform: 'linux', arch: 'x64' });
  assert.equal(elsewhere.speech.atRest().used, null, 'the graphics card decides');
  elsewhere.settings.chosen = 'an engine of another version';
  assert.equal(elsewhere.speech.atRest().used, null);
  elsewhere.settings.chosen = QWEN.id;
  assert.equal(elsewhere.speech.atRest().used, QWEN.id);
  assert.deepEqual([forks.length, elsewhere.forks.length], [0, 0]);
});

test('a Core ML model that another app has is run where it is, by the program made for it', async (t) => {
  const { open, sent, beside, speech } = setUp(t, { chosen: V3, other: withV3 });
  open();
  await tick();
  const [{ engine, program, detector }] = sent('load');
  assert.deepEqual([engine, program], [path.join(beside.app.coreMl, 'parakeet-tdt-0.6b-v3-coreml'), '/app/axiboard-speech']);
  assert.match(detector, /silero/);
  assert.equal('language' in sent('open')[0], false);
  const { engines, detector: shown } = await speech.status();
  const last = engines.at(-1);
  assert.deepEqual([last.id, last.name, last.isUsed, last.isBest, last.sharedBy], [V3, 'Parakeet v3', true, false, { app: 'Another app', toDownload: 0 }]);
  assert.match(last.note, /up to a minute/);
  assert.equal('note' in engines[0], false);
  assert.match(shown.path, /silero/);
  assert.equal(speech.atRest().used, V3);
});

test('what macOS made ready for that program is in the list once it is there', async (t) => {
  const { speech, beside } = setUp(t);
  assert.equal((await speech.status()).prepared, null);
  const at = path.join(path.dirname(beside.app.files), '..', 'prepared');
  fs.mkdirSync(path.join(at, 'bundles'), { recursive: true });
  fs.writeFileSync(path.join(at, 'bundles', 'one'), 'ready');
  assert.deepEqual((await speech.status()).prepared, { path: at, bytes: 5 });
});

test('where nothing runs them, Core ML models are not offered, and the files of the catalog are', async (t) => {
  const { speech, open, sent, beside } = setUp(t, {
    installed: [PARAKEET],
    chosen: QWEN.id,
    tinyAsrProgram: TINY_PROGRAM,
    coreMlProgram: null,
    other: (app) => {
      withV3(app);
      app.putFile(QWEN.file.name, QWEN.file.bytes);
    },
  });
  const { engines } = await speech.status();
  assert.deepEqual(
    engines.map(({ id }) => id),
    ENGINES.map(({ id }) => id),
  );
  open();
  await tick();
  const [load] = sent('load');
  assert.deepEqual([load.engine, 'program' in load], [path.join(beside.app.files, QWEN.file.name), false]);
});

test('without another app there is nothing of one', async (t) => {
  const { speech } = setUp(t, { tinyAsrProgram: TINY_PROGRAM });
  const alone = createSpeech({ ...speech.deps, otherApps: undefined, preparedModels: undefined });
  t.after(() => {
    alone.dispose();
  });
  assert.equal((await alone.status()).prepared, null);
  assert.equal(alone.atRest().engines.length, ENGINES.length);
});

test('a model of another app is not deleted, and what runs it goes on', async (t) => {
  const { speech, open, children, beside } = setUp(t, { chosen: V3, other: withV3 });
  open();
  await tick();
  await assert.rejects(speech.remove(V3), /Another app keeps this model/);
  assert.deepEqual([children[0].killed, fs.readdirSync(beside.app.coreMl)], [false, ['parakeet-tdt-0.6b-v3-coreml']]);
});

test('TinyASR is loaded with what runs it, its files and the language of the computer', async (t) => {
  const { open, sent, models } = setUp(t, { chosen: TINY.id, installed: [TINY], language: null, tinyAsrProgram: TINY_PROGRAM });
  open();
  await tick();
  const [load] = sent('load');
  const at = (file) => path.join(models, storedName(file));
  assert.equal(load.engine, at(TINY.file));
  assert.deepEqual(load.tinyAsr, { program: '/app/tinyasr.wasm', voice: at(TINY.tinyAsr.voice), languages: at(TINY.tinyAsr.languages), usual: 'it' });
  assert.equal('language' in sent('open')[0], false);
});

test('the language of the computer is said only when TinyASR writes it', async (t) => {
  for (const systemLanguage of ['fr', '']) {
    const { open, sent } = setUp(t, { chosen: TINY.id, installed: [TINY], language: 'es', systemLanguage, tinyAsrProgram: TINY_PROGRAM });
    open();
    await tick();
    assert.equal('usual' in sent('load')[0].tinyAsr, false);
    assert.equal(sent('open')[0].language, 'es');
  }
});

test('a language that the engine does not write is refused with the way out, and nothing is loaded', async (t) => {
  const { open, sent, speech } = setUp(t, { chosen: TINY.id, installed: [TINY], language: 'de', tinyAsrProgram: TINY_PROGRAM });
  const { microphone } = open();
  await assert.rejects(microphone.close(), { code: 'other-language', message: /TinyASR does not write the language chosen in Settings › Voice/ });
  assert.deepEqual(sent('load'), []);
  assert.equal(await speech.isReady(), true);
});

test('an app without what runs TinyASR does not offer it, not even to who had chosen it', async (t) => {
  const { speech, open, sent } = setUp(t, { chosen: TINY.id });
  const { engines } = await speech.status();
  assert.equal(
    engines.some(({ id }) => id === TINY.id),
    false,
  );
  open();
  await tick();
  assert.match(sent('load')[0].engine, /Qwen3-ASR/);
});

test('what to know of TinyASR before it is downloaded is in the list', async (t) => {
  const { speech } = setUp(t, { tinyAsrProgram: TINY_PROGRAM });
  const { engines } = await speech.status();
  assert.equal(engines.find(({ id }) => id === TINY.id).note, TINY.note);
});
