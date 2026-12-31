// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation with the real library and the real models, only when asked, on a Mac (its voices speak the sentences):
//   AXIBOARD_TEST_SPEECH=<data folder> node testing/run-node-tests.mjs test/speech-real.test.js
// The folder is one whose speech-models has the engines to try (~/.axiboard-dev, once they were downloaded from the
// app). The Core ML models that FluidVoice has on this Mac are tried too, with the program compiled here: the first time
// macOS takes up to a minute for each. TinyASR is tried once its program is there (npm run tinyasr). The engine runs in a process of its own, as in the app, with Node in Electron's place.
const srcPaths = require('../testing/paths');
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, fork } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { RATE } = require('../testing/speech-fakes');
const { ENGINES, ownFilesOf, storedName, VOICE_DETECTOR } = require(srcPaths.file('src/main/speech/catalog'));
const { foundEngines, otherAppsOf } = require(srcPaths.file('src/main/speech/other-apps'));
const { createSpeech } = require(srcPaths.file('src/main/speech/service'));
const { tinyAsrProgram } = require(srcPaths.file('src/main/speech/tinyasr-program'));
const { buildCoreMlProgram } = require('../scripts/after-pack-core-ml');

const dataDir = process.env.AXIBOARD_TEST_SPEECH;
const isHere = (engine) => [VOICE_DETECTOR, ...ownFilesOf(engine)].every((file) => fs.existsSync(path.join(dataDir, 'speech-models', storedName(file))));
const otherApps = otherAppsOf(process.platform, os.homedir());
const found = dataDir ? foundEngines(otherApps) : [];
const tinyAsr = tinyAsrProgram({ resourcesPath: undefined, compiled: path.join(__dirname, '..', 'build', 'tinyasr.wasm'), exists: fs.existsSync });
const engines = dataDir ? [...ENGINES.filter((engine) => isHere(engine) && (!engine.tinyAsr || tinyAsr)), ...found] : [];
const onMac = process.platform === 'darwin' ? false : 'the sentences are spoken by the voices of a Mac';
const whyNot = dataDir ? onMac : 'set AXIBOARD_TEST_SPEECH to a data folder with speech models to run against the real ones';

const PORT = 'process.parentPort = { postMessage: (message) => process.send(message), on: (name, hear) => process.on(name, (data) => hear({ data })) };';
const forkAsElectron = (file) =>
  fork(file, [], {
    execArgv: ['--import', pathToFileURL(require.resolve('tsx')).href, '--import', `data:text/javascript,${encodeURIComponent(PORT)}`],
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
const utilityProcess = {
  fork: (file) => {
    const child = forkAsElectron(file);
    child.postMessage = (message) => child.send(message);
    return child;
  },
};

/** A sentence, in the voice of this Mac: the samples of the WAV file `say` writes. */
function spoken(t, text, voice = 'Samantha') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-real-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const file = path.join(folder, 'said.wav');
  execFileSync('/usr/bin/say', ['-v', voice, '-o', file, '--file-format=WAVE', `--data-format=LEI16@${RATE}`, text]);
  const bytes = fs.readFileSync(file);
  const data = bytes.indexOf('data', 12, 'latin1') + 8;
  return Int16Array.from({ length: (bytes.length - data) >> 1 }, (_, at) => bytes.readInt16LE(data + at * 2));
}

/** What is written of these samples, sent as a microphone sends them. */
async function dictated(speech, samples, mode = 'dictation') {
  const events = [];
  const microphone = speech.open({
    mode,
    onEvent: (event) => {
      events.push(event);
    },
  });
  for (let at = 0; at < samples.length; at += 1600) microphone.push(samples.slice(at, at + 1600));
  return { text: await microphone.close(), events };
}

const silence = (seconds) => new Int16Array(seconds * RATE);
// nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator -- a noise to listen to, not a secret
const hiss = (seconds) => Int16Array.from({ length: seconds * RATE }, () => Math.round((Math.random() - 0.5) * 2000));

/** The program for the Core ML models, compiled once. */
const programs = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-real-program-'));
after(() => {
  fs.rmSync(programs, { recursive: true, force: true });
});
const coreMlProgram = found.length > 0 && !onMac ? path.join(programs, 'axiboard-speech') : null;
if (coreMlProgram) buildCoreMlProgram(coreMlProgram);

test('there is at least one engine to try', { skip: whyNot }, () => {
  assert.notEqual(engines.length, 0);
});

for (const engine of engines) {
  test(`${engine.name} writes what is said, nothing for a noise, and hears its name`, { skip: whyNot, timeout: 240_000 }, async (t) => {
    let language = 'en';
    const speech = createSpeech({
      dataDir,
      otherApps,
      coreMlProgram,
      tinyAsrProgram: tinyAsr,
      systemLanguage: () => 'it',
      platform: process.platform,
      arch: process.arch,
      utilityProcess,
      fetchImpl: fetch,
      chosenEngine: () => engine.id,
      language: () => language,
      projectNames: () => ['Sunflower'],
      onChange: () => {},
    });
    t.after(() => {
      speech.dispose();
    });
    assert.equal((await speech.status()).unavailable, null);
    const { text } = await dictated(speech, spoken(t, 'Open the terminal and show me the last commit.'));
    assert.match(text, /^open the terminal and show me the last commit\.?$/i);
    // A quarter of a second, and an answer to a question of the app.
    language = 'it';
    assert.notEqual((await dictated(speech, spoken(t, 'Sì.', 'Alice'))).text, '');
    language = 'en';
    assert.equal((await dictated(speech, silence(5))).text, '');
    assert.equal((await dictated(speech, hiss(5))).text, '');
    const { events } = await dictated(speech, spoken(t, 'Axiboard, stop the music.'), 'calls');
    const [called] = events.filter((event) => event.type === 'called');
    assert.match(called.text, /stop the music/i);
  });
}
