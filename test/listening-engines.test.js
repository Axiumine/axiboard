// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech engines and the microphone: what comes and goes on this computer, brought by the user here or by a paired
// phone, and that no engine opens a microphone that was closed.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { phoneOf, settled, setUp } = require('./listening-app');

const broadcast = require(srcPaths.file('src/main/broadcast'));

test('an engine that is downloaded is the one in use when there was none, and a deleted one leaves its place', async (t) => {
  const { ask, speech, settings, keys, now } = await setUp(t, { downloaded: [] });
  const done = ask('download-speech-engine', 'two');
  speech.waiting.get('two').finish();
  assert.deepEqual(await done, { error: null });
  await settled();
  assert.deepEqual([settings.global.voiceEngine, now().hasEngine, keys.size], ['two', true, 1]);
  const second = ask('download-speech-engine', 'one');
  speech.waiting.get('one').finish();
  await second;
  assert.equal(settings.global.voiceEngine, 'two', 'the choice stays');
  assert.deepEqual(await ask('delete-speech-engine', 'two'), { error: null });
  await settled();
  assert.deepEqual([settings.global.voiceEngine, now().hasEngine], ['one', true]);
  assert.deepEqual(await ask('delete-speech-engine', 'one'), { error: null });
  assert.equal(settings.global.voiceEngine, '');
  assert.deepEqual(await ask('delete-speech-engine', 'broken'), { error: 'It is in use' });
  assert.deepEqual(
    (await ask('get-speech')).engines.map(({ state }) => state),
    ['missing', 'missing'],
  );
});

test('a download that fails says why, and one that is cancelled says nothing', async (t) => {
  const { ask, speech, settings } = await setUp(t, { downloaded: [] });
  const failed = ask('download-speech-engine', 'one');
  speech.waiting.get('one').fail(new Error('No network'));
  assert.deepEqual(await failed, { error: 'No network' });
  const cancelled = ask('download-speech-engine', 'one');
  ask('cancel-speech-download', 'one');
  assert.deepEqual(await cancelled, { error: null });
  assert.equal(settings.global.voiceEngine, undefined);
});

test('the engines that change are told to the main window and to the phones, and looked at again', async (t) => {
  const { listening, speech, now, keys } = await setUp(t, { downloaded: [] });
  const told = [];
  t.after(
    broadcast.addSink((channel) => {
      told.push(channel);
    }),
  );
  speech.ready.add('one');
  listening.enginesChanged();
  await settled();
  assert.deepEqual([told, now().hasEngine, keys.size], [['speech-changed'], true, 1]);
});

test('a phone downloads an engine as the settings do, and the microphone that waited for one stays closed', async (t) => {
  const { speech, settings, now } = await setUp(t, { downloaded: [], global: { voiceAlwaysListening: true } });
  const phone = phoneOf();
  assert.deepEqual(
    (await phone('get-speech')).engines.map(({ state }) => state),
    ['missing', 'missing'],
  );
  assert.deepEqual(await phone('download-speech-engine', 'two'), { error: null });
  speech.waiting.get('two').finish();
  await settled();
  assert.deepEqual([settings.global.voiceEngine, settings.global.voiceAlwaysListening, now().hasEngine], ['two', false, true]);
  assert.equal(speech.streams.length, 0);
});

test('always listening does not wait for an engine: it is turned off, says so, and no phone opens the microphone', async (t) => {
  const { speech, settings, now, ask, electron, notified } = await setUp(t, { downloaded: ['two'], global: { voiceAlwaysListening: true, voiceEngine: 'one' } });
  assert.deepEqual([settings.global.voiceAlwaysListening, now().state.mode], [false, 'off'], 'the engine in use is not there as the app starts');
  assert.deepEqual([now().state.problem, notified], ['Always listening is off: its engine was not ready.', [['', 'Always listening is off', true]]]);
  assert.deepEqual(await phoneOf()('delete-speech-engine', 'one'), { error: null });
  await settled();
  assert.deepEqual([settings.global, now().hasEngine], [{ voiceAlwaysListening: false, voiceEngine: 'two' }, true]);
  assert.deepEqual([speech.streams, electron.windows.length], [[], 1], 'only the window that waits for the shortcut');
  await ask('open-voice-command');
  assert.equal(now().state.problem, null);
});

test('an engine that a phone downloads does not open the microphone when the one in use goes meanwhile', async (t) => {
  const { speech, settings, now, ask, wanted } = await setUp(t, { global: { voiceAlwaysListening: true, voiceEngine: 'one' } });
  await phoneOf()('download-speech-engine', 'two');
  assert.equal(now().state.mode, 'always');
  await ask('delete-speech-engine', 'one');
  await settled();
  assert.deepEqual([settings.global.voiceAlwaysListening, wanted().isWanted], [false, false]);
  speech.waiting.get('two').finish();
  await settled();
  assert.deepEqual([settings.global.voiceEngine, now().hasEngine, now().state.mode, wanted().isWanted, speech.streams.length], ['two', true, 'off', false, 1]);
});

test('always listening goes on with the engine that takes the place of a deleted one', async (t) => {
  const { settings, now, ask, wanted, notified } = await setUp(t, { downloaded: ['one', 'two'], global: { voiceAlwaysListening: true, voiceEngine: 'one' } });
  await ask('delete-speech-engine', 'one');
  await settled();
  assert.deepEqual([settings.global, now().state.mode, wanted().isWanted], [{ voiceAlwaysListening: true, voiceEngine: 'two' }, 'always', true]);
  await ask('delete-speech-engine', 'two');
  await settled();
  assert.deepEqual([settings.global, now().state.mode, wanted().isWanted, notified.length], [{ voiceAlwaysListening: false, voiceEngine: '' }, 'off', false, 1]);
});

test('while no one can tell which engine there is, always listening stays on and hears nothing; it begins when the user asks for it', async (t) => {
  const { speech, settings, saveSettings, now, notified } = await setUp(t, { isUnknown: true, global: { voiceAlwaysListening: true } });
  assert.deepEqual([settings.global.voiceAlwaysListening, now().state.mode, now().hasEngine, notified], [true, 'off', false, []]);
  speech.isUnknown = false;
  await saveSettings({ voiceAlwaysListening: true });
  // Another setting that changes meanwhile takes nothing from what the user asked.
  await saveSettings({ voiceLanguage: 'it' });
  await settled();
  assert.deepEqual([now().state.mode, notified], ['always', []]);
});

const LATER = {
  'the language, which a phone may change': ({ saveSettings }) => saveSettings({ voiceLanguage: 'it' }),
  'the model for commands, which a phone may change': ({ saveSettings }) => saveSettings({ voiceModel: 'one' }),
  'the list of the engines': ({ listening }) => {
    listening.enginesChanged();
  },
};
for (const [what, change] of Object.entries(LATER)) {
  test(`no change but the user's own opens the microphone that did not hear until then: ${what}`, async (t) => {
    const app = await setUp(t, { isUnknown: true, global: { voiceAlwaysListening: true } });
    app.speech.isUnknown = false;
    await change(app);
    await settled();
    assert.deepEqual([app.settings.global.voiceAlwaysListening, app.now().state.mode, app.now().hasEngine], [false, 'off', true]);
    assert.deepEqual([app.speech.streams, app.notified.length], [[], 1]);
  });
}

test('always listening that hears goes on when the language changes', async (t) => {
  const { saveSettings, now, notified } = await setUp(t, { global: { voiceAlwaysListening: true } });
  await saveSettings({ voiceLanguage: 'it' });
  await settled();
  assert.deepEqual([now().state.mode, notified], ['always', []]);
});

test('a phone that asks as the app starts turns off nothing whose engine is there', async (t) => {
  const { main, settings, now, notified } = await setUp(t, { isDrawn: false, global: { voiceAlwaysListening: true } });
  assert.deepEqual(await phoneOf()('use-speech-engine', 'one'), { error: null });
  assert.deepEqual([settings.global.voiceAlwaysListening, notified], [true, []]);
  main.webContents.emit('did-finish-load');
  await settled();
  assert.equal(now().state.mode, 'always');
});

test('a phone that asks as the app starts turns off what has no engine yet', async (t) => {
  const { main, settings, speech, now, notified } = await setUp(t, { isDrawn: false, downloaded: [], global: { voiceAlwaysListening: true } });
  await phoneOf()('download-speech-engine', 'one');
  speech.waiting.get('one').finish();
  main.webContents.emit('did-finish-load');
  await settled();
  assert.deepEqual([settings.global.voiceAlwaysListening, now().state.mode, notified.length], [false, 'off', 1]);
});

for (const [method, id] of [
  ['download-speech-engine', 'two'],
  ['use-speech-engine', 'one'],
  ['delete-speech-engine', 'two'],
]) {
  test(`always listening that does not hear yet is off before a phone changes the engines: ${method}`, async (t) => {
    const { listening, speech, settings, now, notified } = await setUp(t, { isUnknown: true, global: { voiceAlwaysListening: true } });
    speech.isUnknown = false;
    assert.deepEqual(await phoneOf()(method, id), { error: null });
    listening.enginesChanged();
    await settled();
    assert.deepEqual([settings.global.voiceAlwaysListening, now().state.mode, speech.streams, notified.length], [false, 'off', [], 1]);
  });
}

test('a setting that cannot be saved is said in the log, and the microphone stays closed', async (t) => {
  const { listening, speech, saves, now, logged, notified } = await setUp(t, { global: { voiceAlwaysListening: true } });
  saves.why = 'The disk is full';
  speech.ready.clear();
  listening.enginesChanged();
  await settled();
  assert.deepEqual([now().state.mode, notified, logged], ['off', [], [['[listening]', 'The disk is full']]]);
});

test('an engine that goes is told once, however often the list changes before the setting is saved', async (t) => {
  const { listening, speech, saves, settings, notified } = await setUp(t, { global: { voiceAlwaysListening: true } });
  let save;
  saves.until = new Promise((resolve) => {
    save = resolve;
  });
  speech.ready.clear();
  for (let change = 0; change < 3; change += 1) {
    listening.enginesChanged();
    await settled();
  }
  save();
  await settled();
  assert.deepEqual([settings.global.voiceAlwaysListening, notified.length], [false, 1]);
});

test("a model of another app is asked for to be used, and is not this app's to delete", async (t) => {
  const { ask, speech, settings } = await setUp(t, { global: { voiceEngine: 'one' } });
  speech.shared.add('two');
  const done = ask('download-speech-engine', 'two');
  speech.waiting.get('two').finish();
  assert.deepEqual([await done, settings.global.voiceEngine], [{ error: null }, 'two']);
  speech.remove = async () => {
    throw new Error('Another app keeps this model');
  };
  assert.deepEqual(await ask('delete-speech-engine', 'two'), { error: 'Another app keeps this model' });
  assert.equal(settings.global.voiceEngine, 'two', 'the choice stays');
});

test('the pages are told which engine the first dictation downloads, until it is here', async (t) => {
  const first = { id: 'one', name: 'Engine one', bytes: 39_000_000 };
  const { ask, listening, speech, settings, now, keys } = await setUp(t, { downloaded: [] });
  assert.equal(now().toDownload, null, 'one has to be chosen');
  speech.first = first;
  listening.enginesChanged();
  await settled();
  assert.deepEqual([now().toDownload, now().hasEngine, keys.size], [first, false, 0]);
  const done = ask('download-speech-engine', first.id);
  speech.waiting.get(first.id).finish();
  await done;
  await settled();
  assert.deepEqual([now().toDownload, now().hasEngine, settings.global.voiceEngine, keys.size], [null, true, first.id, 1]);
  assert.deepEqual([speech.streams, now().state.mode], [[], 'off'], 'the microphone waits for the user');
});
