// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Server opens no microphone, whatever its settings say: they may be those of the desktop app, over the same
// data folder. Always listening that could not hear is still turned off, as everywhere.
const test = require('node:test');
const assert = require('node:assert/strict');

const { settled, setUp } = require('./listening-app');

const server = (t, options = {}) => setUp(t, { isServer: true, global: { voiceAlwaysListening: true }, ...options });
/** What opened the microphone, or would: the keys, its window and what it hears. */
const opened = ({ keys, electron, speech }) => [keys.size, electron.windows.length, speech.streams.length];

test('with its engine there and always listening saved, no microphone opens and nothing is saved', async (t) => {
  const app = await server(t);
  assert.deepEqual([opened(app), app.now().state.mode, app.settings.global.voiceAlwaysListening, app.notified], [[0, 0, 0], 'off', true, []]);
  app.listening.openCommand();
  await settled();
  assert.equal(app.now().state.problem, 'A server opens no microphone: dictate from a paired phone.');
  assert.equal(app.ask('open-dictation', {}), null);
  await app.saveSettings({ voiceShortcut: 'F6' });
  await settled();
  assert.deepEqual(opened(app), [0, 0, 0]);
});

test('deleting its engine turns the saved always listening off, and no microphone was wanted', async (t) => {
  const app = await server(t);
  await app.listening.keepClosed();
  assert.equal(app.settings.global.voiceAlwaysListening, true);
  await app.listening.engines.remove('one');
  await settled();
  assert.deepEqual([app.settings.global.voiceAlwaysListening, opened(app)], [false, [0, 0, 0]]);
});

test('an engine that comes late turns it off too', async (t) => {
  const app = await server(t, { isUnknown: true });
  assert.equal(app.settings.global.voiceAlwaysListening, true);
  app.speech.isUnknown = false;
  app.listening.enginesChanged();
  await settled();
  assert.deepEqual([app.now().hasEngine, app.settings.global.voiceAlwaysListening, opened(app)], [true, false, [0, 0, 0]]);
});
