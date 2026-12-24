// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech engines for a phone (remote-speech.ts), called as a phone calls
// them: what it may do with them, and that nothing it does opens the
// computer's microphone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const { offerEngines } = require(paths.file('remote-speech'));

const FULL = { code: 'disk-full', message: 'There is not enough room on the disk', needed: 3e9, free: 1e9 };

/** The computer: `ready` are the engines it has. A download goes on until the test ends it. */
function setUp({ ready = [], saved = {}, unavailable = null } = {}) {
  const settings = { voiceEngine: '', voiceAlwaysListening: false, ...saved };
  const have = new Set(ready);
  const downloads = new Map();
  const did = [];
  const hasEngine = async () => have.has(settings.voiceEngine || 'small');
  // What the computer's microphone does as the settings and the engines change (listening/service.ts).
  let isOpen = false;
  let everOpened = false;
  const settle = async () => {
    const was = isOpen;
    isOpen = settings.voiceAlwaysListening && await hasEngine();
    everOpened ||= isOpen && !was;
  };
  const saveSettings = async (patch) => {
    did.push(['save', patch]);
    Object.assign(settings, patch);
    await settle();
  };
  const engines = {
    status: async () => ({ unavailable, engines: unavailable ? [] : ['small', 'large'].map((id) => ({ id, state: have.has(id) ? 'ready' : 'missing', error: downloads.get(id)?.error ?? null })) }),
    download: (id) => {
      did.push(['download', id]);
      return new Promise((resolve, reject) => {
        downloads.set(id, {
          finish: async () => {
            have.add(id);
            if (!(await hasEngine())) await saveSettings({ voiceEngine: id });
            await settle();
            resolve(null);
          },
          stop: (error) => { downloads.set(id, { error }); resolve(error.message); },
          crash: () => { reject(new Error('The settings could not be saved')); },
        });
      });
    },
    cancel: (id) => { did.push(['cancel', id]); },
    remove: async (id) => {
      if (id === 'large') throw new Error('It is in use');
      have.delete(id);
      await settle();
      return null;
    },
  };
  const logged = [];
  offerEngines(engines, { hasEngine, choices: () => ({ isAlwaysListening: settings.voiceAlwaysListening }), saveSettings, log: { error: (...args) => { logged.push(args.join(' ')); } } });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: 'phone', name: 'Phone' } });
    return error === undefined ? result : { refused: error };
  };
  return { api, call, settings, did, downloads, logged, ready: settle, wasOpened: () => everOpened, isOpen: () => isOpen };
}

test('a phone reads the engines as the settings of the computer show them', async () => {
  const { call } = setUp({ ready: ['small'] });
  assert.deepEqual(await call('get-speech'), { unavailable: null, engines: [{ id: 'small', state: 'ready', error: null }, { id: 'large', state: 'missing', error: null }] });
  assert.deepEqual(await setUp({ unavailable: 'Not on this computer' }).call('get-speech'), { unavailable: 'Not on this computer', engines: [] });
});

test('a download is answered as it starts, so it needs no phone to go on', async () => {
  const { call, downloads, settings, did } = setUp();
  assert.deepEqual(await call('download-speech-engine', 'large'), { error: null });
  assert.deepEqual(did, [['download', 'large']], 'it is under way, and nobody waits for it');
  await downloads.get('large').finish();
  assert.equal(settings.voiceEngine, 'large');
  assert.equal((await call('get-speech')).engines[1].state, 'ready');
});

test('why a download stopped is in the list, with the room that is missing', async () => {
  const { call, downloads, logged } = setUp();
  await call('download-speech-engine', 'large');
  downloads.get('large').stop(FULL);
  assert.deepEqual((await call('get-speech')).engines[1].error, FULL);
  assert.deepEqual(logged, []);
});

test('a download that ends badly after its phone is gone is said in the log, and nothing else falls', async () => {
  const { call, downloads, logged } = setUp();
  await call('download-speech-engine', 'large');
  downloads.get('large').crash();
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.deepEqual(logged, ['[speech] The settings could not be saved']);
});

test('only an engine of the list is downloaded, chosen, cancelled or deleted', async () => {
  const { call, did } = setUp();
  for (const method of ['download-speech-engine', 'use-speech-engine', 'cancel-speech-download', 'delete-speech-engine']) {
    assert.match((await call(method, '../large')).error, /no such engine/i, method);
    for (const wrong of [7, null, '', 'x'.repeat(65)]) assert.match((await call(method, wrong)).refused, /Wrong parameter 1/, method);
  }
  assert.deepEqual(did, []);
});

test('a phone cancels a download, and deletes an engine or hears why not', async () => {
  const { call, did } = setUp({ ready: ['small', 'large'] });
  assert.deepEqual(await call('cancel-speech-download', 'large'), { error: null });
  assert.deepEqual(did, [['cancel', 'large']]);
  assert.deepEqual(await call('delete-speech-engine', 'small'), { error: null });
  assert.deepEqual(await call('delete-speech-engine', 'large'), { error: 'It is in use' });
});

test('an engine is used once it is on the computer', async () => {
  const { call, settings } = setUp({ ready: ['small'] });
  assert.match((await call('use-speech-engine', 'large')).error, /download/i);
  assert.equal(settings.voiceEngine, '');
  assert.deepEqual(await call('use-speech-engine', 'small'), { error: null });
  assert.equal(settings.voiceEngine, 'small');
});

test('an engine that a phone brings back does not open the computer\'s microphone', async () => {
  const saved = { voiceAlwaysListening: true };
  const downloaded = setUp({ saved });
  await downloaded.call('download-speech-engine', 'small');
  await downloaded.downloads.get('small').finish();
  assert.deepEqual([downloaded.settings.voiceAlwaysListening, downloaded.wasOpened()], [false, false], 'a download');

  const chosen = setUp({ saved: { ...saved, voiceEngine: 'large' }, ready: ['small'] });
  await chosen.call('use-speech-engine', 'small');
  assert.deepEqual([chosen.settings, chosen.wasOpened()], [{ voiceEngine: 'small', voiceAlwaysListening: false }, false], 'a choice');
});

test('a microphone the user left open stays so with another engine, and is not opened again once its engine is deleted', async () => {
  const { call, settings, ready, isOpen, downloads } = setUp({ saved: { voiceAlwaysListening: true, voiceEngine: 'small' }, ready: ['small', 'large'] });
  await ready();
  assert.equal(isOpen(), true);
  await call('use-speech-engine', 'large');
  await call('use-speech-engine', 'small');
  assert.equal(isOpen(), true);
  await call('download-speech-engine', 'small');
  assert.deepEqual(await call('delete-speech-engine', 'small'), { error: null });
  assert.deepEqual([settings.voiceAlwaysListening, isOpen()], [false, false]);
  await downloads.get('small').finish();
  assert.equal(isOpen(), false);
});

test('phones hear that the engines changed', () => {
  assert.equal(setUp().api.forwardsEvent('speech-changed'), true);
});
