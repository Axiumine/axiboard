// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation as the rest of the app uses it: the engines to show and download, and a microphone to open, feed and close.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { FakeChild } = require('../testing/speech-fakes');
const { ENGINES, filesOf, storedName } = require(srcPaths.file('src/main/speech/catalog'));
const { createSpeech } = require(srcPaths.file('src/main/speech/service'));

const [QWEN, PARAKEET] = ENGINES;
const tick = () => new Promise((resolve) => { setImmediate(resolve); });

function setUp(t, { gpu = true, chosen = null, installed = [QWEN, PARAKEET], platform = 'darwin', arch = 'arm64', language = 'it', projects = ['Girasole'] } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-service-'));
  t.after(() => { fs.rmSync(dataDir, { recursive: true, force: true }); });
  const models = path.join(dataDir, 'speech-models');
  fs.mkdirSync(models);
  // Files of the right size and nothing in them: they take no room on the disk.
  const put = (file) => { const at = path.join(models, storedName(file)); fs.writeFileSync(at, ''); fs.truncateSync(at, file.bytes); };
  for (const engine of installed) for (const file of filesOf(engine)) put(file);
  const children = [];
  const forks = [];
  const settings = { chosen, language };
  let changes = 0;
  const speech = createSpeech({
    dataDir, platform, arch,
    utilityProcess: {
      fork: (...args) => {
        const child = new FakeChild();
        const post = child.postMessage.bind(child);
        child.postMessage = (message) => {
          post(message);
          if (message.type === 'probe') queueMicrotask(() => { child.answer(gpu === null ? { type: 'unusable', message: 'no library' } : { type: 'probed', gpu }); });
        };
        children.push(child);
        forks.push(args);
        return child;
      },
    },
    fetchImpl: async () => { throw new Error('no network in the tests'); },
    chosenEngine: () => settings.chosen, language: () => settings.language, projectNames: () => projects,
    onChange: () => { changes += 1; },
  });
  t.after(() => { speech.dispose(); });
  const open = (mode = 'dictation') => {
    const events = [];
    return { events, microphone: speech.open({ mode, onEvent: (event) => { events.push(event); } }) };
  };
  return { speech, children, forks, settings, models, open, changes: () => changes, sent: (type) => children.flatMap((child) => child.sent).filter((message) => message.type === type) };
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
  assert.deepEqual(events, [{ type: 'voice', speaking: true }, { type: 'text', text: 'Apri il piano', startedAt: events[1].startedAt }]);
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
  assert.deepEqual(events.map(({ type, code }) => [type, code]), [['failed', 'no-model']]);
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
  assert.deepEqual(sent('drop').map((message) => message.stream), [1]);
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
  const { speech, settings } = setUp(t, { installed: [PARAKEET] });
  const { unavailable, engines } = await speech.status();
  assert.equal(unavailable, null);
  assert.deepEqual(engines.map((engine) => [engine.id, engine.state, engine.isBest, engine.isUsed]), [
    [QWEN.id, 'missing', true, true], [PARAKEET.id, 'ready', false, false], ['nemotron-3.5-asr', 'missing', false, false],
  ]);
  assert.equal(engines[0].name, 'Qwen3-ASR 1.7B');
  assert.equal(engines[0].license.name, 'Apache-2.0');
  settings.chosen = PARAKEET.id;
  assert.deepEqual((await speech.status()).engines.map((engine) => engine.isUsed), [false, true, false]);
});

test('on Windows for Arm there is no dictation, and nothing is started to find it out', async (t) => {
  const { speech, open, children } = setUp(t, { platform: 'win32' });
  assert.deepEqual(await speech.status(), { unavailable: 'There is no dictation engine for Windows on Arm', engines: [] });
  const { microphone } = open();
  await assert.rejects(microphone.close(), { code: 'unavailable' });
  await speech.warmUp();
  assert.deepEqual(children, []);
});

test('where the library does not open the list says why, and on Windows what to install', async (t) => {
  const mac = await setUp(t, { gpu: null }).speech.status();
  assert.deepEqual(mac, { unavailable: 'The dictation engine does not start on this computer: no library', engines: [] });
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
  while (fs.existsSync(path.join(models, storedName(small)))) await new Promise((resolve) => { setTimeout(resolve, 20); });
  while (changes() === 0) await tick();
  const status = (await speech.status()).engines.find((engine) => engine.id === PARAKEET.id);
  assert.equal(status.error.code, 'damaged');
  assert.notEqual(status.state, 'ready');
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
