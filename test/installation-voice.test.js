// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the check of the installation says of the voice and of the screen (src/main/installation/voice.ts, screen.ts): the
// dictation engine, the microphone, Ollama and Axiboard Screen. What nobody uses is no problem, nothing is started to
// find out, and no answer has a folder, an address or the name of a model of the user's own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const paths = require('../testing/paths');

const { voiceParts } = require(paths.file('src/main/installation/voice'));
const { screenParts, screenAppBeside } = require(paths.file('src/main/installation/screen'));
const { ModelProblem } = require(paths.file('src/main/local-model/problem'));
const { foundProgram } = require(paths.file('src/main/screen/mac-program'));

const SECRETS = ['ottavia', '/Users', '192.168', 'acme'];
const MAC = { platform: 'darwin', arch: 'arm64', home: '/Users/ottavia' };
const WINDOWS = { platform: 'win32', arch: 'x64', home: 'C:\\Users\\ottavia' };
const LINUX = { platform: 'linux', arch: 'x64', home: '/home/ottavia' };
const ON_ARM = { ...WINDOWS, arch: 'arm64' };

const engine = (id, state = 'missing', more = {}) => ({ id, name: { qwen: 'Qwen3-ASR 1.7B', parakeet: 'Parakeet Ultra' }[id], state, totalBytes: { qwen: 2_186_271_680, parakeet: 741_604_224 }[id], error: null, ...more });
const failure = (code, more = {}) => ({ code, message: 'EIO: /Users/ottavia/.axiboard/speech-models', needed: null, free: null, ...more });

/** Which of the two switches of the screen is on: of the sessions that look, and of the mouse and the keyboard. */
const LOOKS = { looks: true, acts: false };
const ACTS = { looks: false, acts: true };
const BOTH = { looks: true, acts: true };
const NEITHER = { looks: false, acts: false };

/** A Mac with an engine, its microphone, Ollama with the model of the app, and Axiboard Screen; `changes` are what a test makes different. */
function computerWith({ engines = [engine('qwen', 'ready'), engine('parakeet')], used = 'qwen', first = null, choices = {}, ollama = {}, ...changes } = {}) {
  return {
    computer: MAC,
    hasSpeechLibrary: () => true,
    speechAtRest: () => ({ engines, used, first }),
    freeSpeechBytes: () => 50e9,
    choices: () => ({ engine: '', isAlwaysListening: false, model: 'qwen3.5:4b-q4_K_M', isModelChosen: false, ...choices }),
    microphoneAccess: () => 'granted',
    ollama: {
      running: async () => ({ version: '0.31.2', models: [] }),
      abilitiesOf: async () => ({ callsTools: true, sees: false, reasons: false }),
      ...ollama,
    },
    screen: { turnedOn: () => LOOKS, isThere: () => true, isForThisMac: () => true, isWhole: async () => true, ...changes.screen },
    ...Object.fromEntries(Object.entries(changes).filter(([key]) => key !== 'screen')),
  };
}

async function check(id, changes) {
  const deps = computerWith(changes);
  const answer = await [...voiceParts(deps), ...screenParts(deps)].find((part) => part.id === id).check();
  for (const secret of SECRETS) assert.ok(!JSON.stringify(answer).includes(secret), `${id} tells ${secret}: ${JSON.stringify(answer)}`);
  return answer;
}
/** The state, and that the text says `words`. */
async function says(id, changes, state, words) {
  const answer = await check(id, changes);
  assert.equal(answer.state, state, JSON.stringify(answer));
  assert.match(answer.text, words);
  return answer;
}

const NONE = [engine('qwen'), engine('parakeet')];

test('what is in order', async () => {
  assert.match((await says('dictation', {}, 'ok', /Qwen3-ASR 1\.7B/)).text, /2\.2 GB/);
  await says('microphone', {}, 'ok', /macOS lets Axiboard/);
  assert.deepEqual(await check('ollama'), { state: 'ok', version: '0.31.2', source: 'installed', text: 'It runs on this computer, and has the model for your commands.' });
});

test('who does not use the voice has no problem, whatever is missing', async () => {
  const unused = { engines: NONE, hasSpeechLibrary: () => false, microphoneAccess: () => 'denied', ollama: { running: async () => null }, screen: { turnedOn: () => NEITHER, isThere: () => false } };
  for (const id of ['dictation', 'microphone', 'ollama', 'screen']) assert.equal((await check(id, unused)).state, 'optional', id);
  await says('dictation', { engines: NONE }, 'optional', /No engine is downloaded.*Qwen3-ASR 1\.7B.*2\.2 GB/);
  await says('dictation', { engines: NONE, used: null, computer: LINUX }, 'optional', /No engine is downloaded.*Settings › Voice/);
});

test('an engine whose library is not there, for who uses it', async () => {
  await says('dictation', { hasSpeechLibrary: () => false }, 'fix', /Installing Axiboard again/);
});

test('an engine that is chosen, or the best for this computer, and is not there', async () => {
  await says('dictation', { used: 'parakeet' }, 'fix', /Parakeet Ultra is the engine in use, and is not on this computer/);
  await says('dictation', { engines: NONE, choices: { engine: 'qwen' } }, 'fix', /Qwen3-ASR/);
  await says('dictation', { engines: NONE, choices: { isAlwaysListening: true } }, 'fix', /Qwen3-ASR/);
});

test('which engine is used is not looked for: that would start one', async () => {
  await says('dictation', { computer: LINUX, used: null }, 'unknown', /Qwen3-ASR 1\.7B/);
});

test('a download that goes on, one that stopped, and a disk that is full', async () => {
  for (const state of ['waiting', 'downloading', 'checking']) await says('dictation', { engines: [engine('qwen', state), engine('parakeet')] }, 'optional', /is being downloaded/);
  await says('dictation', { engines: [engine('qwen'), engine('parakeet', 'partial')] }, 'optional', /Parakeet Ultra stopped before its end/);
  await says('dictation', { engines: [engine('qwen', 'partial', { error: failure('offline') }), engine('parakeet')] }, 'optional', /stopped before its end/);
  const full = await says('dictation', { engines: [engine('qwen', 'partial', { error: failure('disk-full', { needed: 2e9, free: 5e8 }) }), engine('parakeet')] }, 'fix', /disk is full/);
  assert.match(full.text, /2 GB.*500 MB/);
  await says('dictation', { engines: [engine('qwen', 'partial', { error: failure('disk-full') }), engine('parakeet')] }, 'fix', /disk is full/);
  await says('dictation', { engines: NONE, freeSpeechBytes: () => 1e9 }, 'optional', /1 GB is free/);
});

test('a kind of computer no engine is made for has no dictation, and no microphone to open for it', async () => {
  for (const id of ['dictation', 'microphone']) await says(id, { computer: ON_ARM, engines: NONE, used: null }, 'unavailable', /no dictation engine/i);
});

test('the permission of the microphone, read and never asked for', async () => {
  await says('microphone', { microphoneAccess: () => 'not-determined' }, 'optional', /macOS asks you the first time/);
  for (const access of ['denied', 'restricted']) {
    await says('microphone', { microphoneAccess: () => access }, 'fix', /System Settings › Privacy & Security › Microphone/);
    await says('microphone', { microphoneAccess: () => access, engines: NONE }, 'optional', /System Settings/);
  }
  await says('microphone', { computer: WINDOWS, microphoneAccess: () => 'denied' }, 'fix', /Windows does not let/);
  await says('microphone', { computer: WINDOWS }, 'ok', /Windows lets/);
  await says('microphone', { microphoneAccess: () => 'unknown' }, 'unknown', /./);
  await says(
    'microphone',
    {
      computer: LINUX,
      microphoneAccess: () => {
        throw new Error('Electron has it on macOS and Windows only');
      },
    },
    'ok',
    /Linux/,
  );
});

const refusing = (code) => ({
  abilitiesOf: async () => {
    throw new ModelProblem(code, 'at 192.168.1.9');
  },
});

test('Ollama without its model, or away: a problem only for who chose a model', async () => {
  const chosen = { choices: { isModelChosen: true } };
  const missing = await says('ollama', { ...chosen, ollama: refusing('missing') }, 'fix', /not on this computer/);
  assert.deepEqual([missing.command, missing.version], ['ollama pull qwen3.5:4b-q4_K_M', '0.31.2']);
  assert.equal((await says('ollama', { ollama: refusing('missing') }, 'optional', /still work/)).command, 'ollama pull qwen3.5:4b-q4_K_M');
  const own = { choices: { isModelChosen: true, model: 'acme/ottavia:7b' }, ollama: refusing('missing') };
  assert.equal((await says('ollama', own, 'fix', /not on this computer/)).command, undefined, "a model of the user's own is not named");
  await says('ollama', { ...chosen, ollama: { running: async () => null } }, 'fix', /does not answer/);
  await says(
    'ollama',
    {
      ...chosen,
      ollama: {
        running: async () => {
          throw new ModelProblem('elsewhere', 'at 192.168.1.9');
        },
      },
    },
    'fix',
    /not on this computer, so nothing was sent/,
  );
  await says('ollama', { ...chosen, ollama: refusing('cloud') }, 'fix', /runs on a server/);
  await says('ollama', { ...chosen, ollama: refusing('on-disk') }, 'fix', /on the disk\. Choose another one/);
  await says('ollama', { ...chosen, ollama: { abilitiesOf: async () => ({ callsTools: false, sees: true, reasons: true }) } }, 'fix', /cannot use tools/);
  await says('ollama', { ...chosen, ollama: refusing('too-slow') }, 'unknown', /took too long/);
  await assert.rejects(
    check('ollama', {
      ollama: {
        running: async () => {
          throw new Error('a fault of ours');
        },
      },
    }),
    /a fault of ours/,
  );
});

test('Ollama whose version cannot be read, and with no model chosen it is not asked', async () => {
  assert.equal((await check('ollama', { ollama: { running: async () => ({ version: '', models: [] }) } })).version, undefined);
  const running = async () => {
    throw new Error('it was asked');
  };
  await says('ollama', { choices: { model: '', isModelChosen: true }, ollama: { running } }, 'optional', /No model is chosen/);
});

test('Axiboard Screen: there, whole, and with a permission only macOS and the program know', async () => {
  const there = await says('screen', {}, 'unknown', /only be told while it runs/);
  assert.equal(there.source, 'app');
  await says('screen', { screen: { isThere: () => false } }, 'fix', /missing from Axiboard/);
  await says('screen', { screen: { isWhole: async () => false } }, 'fix', /signature/);
  await says('screen', { screen: { isForThisMac: () => false } }, 'unavailable', /macOS 14/);
  for (const computer of [WINDOWS, LINUX]) await says('screen', { computer }, 'unavailable', /Only a Mac/);
  await says(
    'screen',
    {
      screen: {
        turnedOn: () => NEITHER,
        isWhole: () => {
          throw new Error('it was looked at');
        },
      },
    },
    'optional',
    /^Turned off: sessions do not look at the screen, and Axiboard does not use the mouse and the keyboard\.$/,
  );
});

test('Axiboard Screen: one switch is enough for it to count, and only what is on is named', async () => {
  const textOf = async (turnedOn, more = {}) => (await check('screen', { screen: { turnedOn: () => turnedOn, ...more } })).text;
  const unknown = (permissions) => `It is there, and whole. Whether macOS lets it ${permissions} can only be told while it runs.`;
  assert.equal(await textOf(LOOKS), unknown('record the screen'));
  for (const turnedOn of [ACTS, BOTH]) {
    assert.equal((await check('screen', { screen: { turnedOn: () => turnedOn } })).state, 'unknown');
    assert.equal(await textOf(turnedOn), unknown('record the screen and use the mouse and the keyboard (Accessibility)'), 'it looks at what it acts on');
  }
  const missing = { isThere: () => false };
  assert.match(await textOf(LOOKS, missing), /, so sessions cannot look at the screen\. /);
  assert.match(await textOf(ACTS, missing), /, so Axiboard cannot use the mouse and the keyboard\. /);
  assert.match(await textOf(BOTH, missing), /, so sessions cannot look at the screen and Axiboard cannot use the mouse and the keyboard\. /);
  for (const [changes, state] of [
    [missing, 'fix'],
    [{ isWhole: async () => false }, 'fix'],
    [{ isForThisMac: () => false }, 'unavailable'],
  ]) {
    assert.equal((await check('screen', { screen: { turnedOn: () => ACTS, ...changes } })).state, state);
  }
});

test('it is looked for where the app starts it from', { skip: process.platform === 'win32' }, () => {
  const execPath = '/Applications/Axiboard-Test.app/Contents/MacOS/Axiboard-Test';
  const app = screenAppBeside(execPath);
  assert.equal(app, '/Applications/Axiboard-Test.app/Contents/Helpers/Axiboard-Test Screen.app');
  assert.ok(foundProgram({ execPath, release: '25.0.0', exists: (file) => file.startsWith(app + path.sep) }));
});

test('a model that another app has is offered before a download', async () => {
  const shared = (id, name) => ({ ...engine(id), name, sharedBy: { app: 'FluidVoice', toDownload: 5 } });
  await says('dictation', { engines: [...NONE, shared('v3', 'Parakeet v3'), shared('pro', 'Fluid Parakeet Pro')] }, 'optional', /^No engine is chosen yet\. FluidVoice has Parakeet v3, Fluid Parakeet Pro on this computer/);
});

test('who chose no engine is told what the first dictation downloads', async () => {
  const first = { id: 'tiny', name: 'TinyASR', bytes: 39_257_754 };
  const engines = [...NONE, { ...engine('tiny'), name: 'TinyASR', totalBytes: first.bytes }];
  const brings = { engines, used: 'tiny', first };
  await says('dictation', brings, 'optional', /^No engine is chosen yet: the first dictation downloads TinyASR, which takes 39 MB\.$/);
  await says('dictation', { ...brings, freeSpeechBytes: () => 1e7 }, 'optional', /Only 10 MB is free on its disk\.$/);
  const shared = { ...engine('v3', 'ready'), name: 'Parakeet v3', sharedBy: { app: 'FluidVoice', toDownload: 0 } };
  await says('dictation', { ...brings, engines: [...engines, shared] }, 'optional', /downloads TinyASR.* FluidVoice has Parakeet v3 on this computer: use it from there/);
  await says('dictation', { ...brings, choices: { isAlwaysListening: true } }, 'fix', /TinyASR is the engine in use, and is not on this computer/);
});
