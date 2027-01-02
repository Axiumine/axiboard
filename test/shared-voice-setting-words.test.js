// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone and the terminal of Axiboard Server say of the speech engines and the local models
// (shared/src/voice-setting-words.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { sizeText, isComing, stateText, stoppedText, deleteLoses, modelSize, modelProblem, understoodText } = require('../shared/src/voice-setting-words.ts');

const engine = (more = {}) => ({ id: 'one', name: 'One', state: 'missing', bytes: 0, totalBytes: 2.2e9, error: null, ...more });

test('a size is whole megabytes, or gigabytes with one digit at most', () => {
  assert.equal(sizeText(740e6), '740 MB');
  assert.equal(sizeText(2.25e9), '2.3 GB');
  assert.equal(sizeText(1e9), '1 GB');
});

test('an engine says where it is', () => {
  const states = ['missing', 'partial', 'waiting', 'downloading', 'checking', 'ready'];
  assert.deepEqual(
    states.map((state) => stateText(engine({ state, bytes: 5e8 }))),
    ['2.2 GB to download', '500 MB of 2.2 GB downloaded', 'Waiting…', '500 MB of 2.2 GB', 'Checking what came…', '2.2 GB on the computer’s disk'],
  );
  assert.deepEqual(
    states.filter((state) => isComing(engine({ state }))),
    ['waiting', 'downloading', 'checking'],
  );
});

test('an engine of another app says whose it is and what is missing', () => {
  const shared = (state, toDownload, note) => stateText(engine({ state, note, sharedBy: { app: 'FluidVoice', toDownload } }));
  const where = '2.2 GB on the computer, in the folder of FluidVoice. It is used from there, and nothing is copied.';
  assert.equal(shared('ready', 0), where);
  assert.equal(shared('missing', 1e6, 'Slow.'), `${where} Only the voice detector is missing (1 MB): it comes when you press Use. Slow.`);
  assert.equal(shared('downloading', 1e6), 'Getting the voice detector, which every engine needs…');
});

test('a download that stopped says why, and with the room there is when that was why', () => {
  assert.equal(stoppedText(engine()), null);
  const stopped = (needed, free) => stoppedText(engine({ error: { code: 'x', message: 'No network.', needed, free } }));
  assert.equal(stopped(null, null), 'No network.');
  assert.equal(stopped(2e9, null), 'No network.');
  assert.equal(stopped(2e9, 1e6), 'There is not enough room on the computer’s disk: the download needs 2 GB, and 1 MB are free.');
});

test('what deleting an engine loses', () => {
  assert.equal(deleteLoses(engine({ state: 'partial', bytes: 5e8 })), 'The 500 MB that came are lost, and a download starts from the beginning.');
  assert.equal(deleteLoses(engine({ state: 'ready' })), 'It can be downloaded again.');
});

test('a model says how large it is, or how far its download is', () => {
  const model = { name: 'small', bytes: 3e9, about: '', isInstalled: false };
  assert.equal(modelSize(model, null), 'About 3 GB to download');
  assert.equal(modelSize({ ...model, isInstalled: true }, undefined), '3 GB on the computer’s disk');
  assert.equal(modelSize(model, { name: 'small', done: 0, total: 0 }), 'Starting…');
  assert.equal(modelSize(model, { name: 'small', done: 1e9, total: 3e9 }), '1 GB of 3 GB');
  assert.equal(modelSize(model, { name: 'other', done: 1, total: 2 }), 'About 3 GB to download');
});

test('why what is asked in your own words is not understood now', () => {
  const state = { isRunning: true, problem: null, models: [] };
  assert.equal(modelProblem(undefined), null);
  assert.equal(modelProblem(state), null);
  assert.equal(modelProblem({ ...state, problem: 'No tools.' }), 'The computer says: No tools.');
  assert.match(modelProblem({ ...state, isRunning: false }), /^Ollama does not answer/);
});

test('a try that was understood', () => {
  assert.equal(understoodText({ said: 'Open the settings', ms: 1240 }), 'It understood “Open the settings” in 1.2 s. Nothing was done.');
});
