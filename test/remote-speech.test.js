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

const NOT_DONE = 'The computer could not do it. See why there, in Settings › Voice.';

/** What a phone reads of an engine. */
const shown = (id, state, error = null) => ({ id, name: id, state, bytes: 0, totalBytes: 7, error, license: { name: 'MIT' }, isBest: false, isSuggested: false, isUsed: false });

/** The computer: `ready` are the engines it has. A download goes on until the test ends it. */
function setUp({ ready = [], unavailable = null, shared = [] } = {}) {
  const have = new Set(ready);
  const downloads = new Map();
  const did = [];
  const engines = {
    status: async () => ({
      unavailable,
      engines: unavailable ? [] : ['small', 'large'].map((id) => ({ ...shown(id, have.has(id) ? 'ready' : 'missing', downloads.get(id)?.error), files: [{ path: `/home/ann/${id}.gguf`, bytes: 7 }], ...(shared.includes(id) && { sharedBy: { app: 'Another app', toDownload: 5 }, note: 'It takes a minute' }) })),
      detector: { path: '/home/ann/detector.gguf', bytes: 5 },
    }),
    download: (id) => {
      did.push(['download', id]);
      return new Promise((resolve, reject) => {
        downloads.set(id, {
          finish: () => {
            have.add(id);
            resolve(null);
          },
          stop: (error) => {
            downloads.set(id, { error });
            resolve(error.message);
          },
          crash: () => {
            reject(new Error('The settings could not be saved'));
          },
        });
      });
    },
    cancel: (id) => {
      did.push(['cancel', id]);
    },
    remove: async (id) => {
      did.push(['remove', id]);
      if (id === 'large') throw new Error("EPERM: operation not permitted, unlink '/home/ann/speech-models/large.gguf'");
      have.delete(id);
    },
  };
  const logged = [];
  offerEngines(engines, {
    keepClosed: async () => {
      did.push(['keep closed']);
    },
    saveSettings: async (patch) => {
      did.push(['save', patch]);
    },
    log: {
      error: (...args) => {
        logged.push(args.join(' '));
      },
    },
  });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: 'phone', name: 'Phone' } });
    return error === undefined ? result : { refused: error };
  };
  return { api, call, did, downloads, logged };
}

test('a phone reads the engines as the settings of the computer show them', async () => {
  const { call } = setUp({ ready: ['small'] });
  assert.deepEqual(await call('get-speech'), { unavailable: null, engines: [shown('small', 'ready'), shown('large', 'missing')] });
});

test('what the disk and the library say stays in the log of the computer, once, and a phone gets words with no path', async () => {
  const why = 'The dictation engine does not start on this computer: dlopen(/home/ann/app/libtranscribe.dylib)';
  const none = setUp({ unavailable: why });
  for (let read = 0; read < 2; read += 1) assert.deepEqual(await none.call('get-speech'), { unavailable: 'Dictation does not work on the computer. See why there, in Settings › Voice.', engines: [] });
  assert.deepEqual(none.logged, [`[speech] ${why}`]);

  const { call, downloads, logged } = setUp({ ready: ['small', 'large'] });
  assert.deepEqual(await call('delete-speech-engine', 'large'), { error: NOT_DONE });
  await call('download-speech-engine', 'small');
  const failed = { code: 'failed', message: "EACCES: permission denied, open '/home/ann/speech-models/small.gguf.part'", needed: null, free: null };
  downloads.get('small').stop(failed);
  assert.deepEqual((await call('get-speech')).engines[0].error, { ...failed, message: NOT_DONE });
  assert.deepEqual(logged, ["[speech] EPERM: operation not permitted, unlink '/home/ann/speech-models/large.gguf'", `[speech] ${failed.message}`]);
});

test('a download is answered as it starts, so it needs no phone to go on', async () => {
  const { call, downloads, did } = setUp();
  assert.deepEqual(await call('download-speech-engine', 'large'), { error: null });
  assert.deepEqual(did, [['keep closed'], ['download', 'large']], 'it is under way, and nobody waits for it');
  downloads.get('large').finish();
  assert.equal((await call('get-speech')).engines[1].state, 'ready');
});

test('why a download stopped is in the list, with the room that is missing', async () => {
  const { call, downloads, logged } = setUp();
  await call('download-speech-engine', 'large');
  downloads.get('large').stop(FULL);
  assert.deepEqual((await call('get-speech')).engines[1].error, { ...FULL, message: 'There is not enough room on the computer’s disk.' });
  assert.deepEqual(logged, [`[speech] ${FULL.message}`]);
});

test('a download that ends badly after its phone is gone is said in the log, and nothing else falls', async () => {
  const { call, downloads, logged } = setUp();
  await call('download-speech-engine', 'large');
  downloads.get('large').crash();
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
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
  assert.deepEqual(await call('delete-speech-engine', 'large'), { error: NOT_DONE });
});

test('an engine is used once it is on the computer', async () => {
  const { call, did } = setUp({ ready: ['small'] });
  assert.match((await call('use-speech-engine', 'large')).error, /download/i);
  assert.deepEqual(did, []);
  assert.deepEqual(await call('use-speech-engine', 'small'), { error: null });
  assert.deepEqual(did, [['keep closed'], ['save', { voiceEngine: 'small' }]]);
});

test('the microphone that is closed is kept so before a phone deletes an engine (listening-engines.test.js has the microphone itself)', async () => {
  const { call, did } = setUp({ ready: ['small'] });
  await call('delete-speech-engine', 'small');
  assert.deepEqual(did, [['keep closed'], ['remove', 'small']]);
});

test('phones hear that the engines changed', () => {
  assert.equal(setUp().api.forwardsEvent('speech-changed'), true);
});

test('a phone is told that another app has a model, and never where', async () => {
  const { call } = setUp({ shared: ['large'] });
  const answer = await call('get-speech');
  assert.deepEqual(answer.engines[1], { ...shown('large', 'missing'), sharedBy: { app: 'Another app', toDownload: 5 }, note: 'It takes a minute' });
  assert.doesNotMatch(JSON.stringify(answer), /ann/);
});

test('a model of another app is used at once, there or not, with what is missing brought first', async () => {
  for (const ready of [[], ['large']]) {
    const { call, did } = setUp({ shared: ['large'], ready });
    assert.deepEqual(await call('use-speech-engine', 'large'), { error: null });
    assert.deepEqual(did, [['keep closed'], ['download', 'large']], 'who downloads it chooses it (listening-engines.test.js)');
  }
});
