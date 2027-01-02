// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The door to the voice for the terminal of Axiboard Server (src/main/app/voice-computer.ts): each call reaches what the
// window's handler calls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { createComputerVoice } = require(srcPaths.file('src/main/app/voice-computer.ts'));

/** The door over a voice that is made up: `calls` is what reached it, `engines` what Settings would list. */
function door({ engines = [] } = {}) {
  const calls = [];
  const fake =
    (name, answer) =>
    (...args) => {
      calls.push([name, ...args]);
      return answer;
    };
  const computer = createComputerVoice({
    immediate: { turns: fake('turns', ['a turn']), said: fake('said', Promise.resolve()), pick: fake('pick', Promise.resolve(true)), listInSight: fake('listInSight'), stopThinking: fake('stopThinking'), dropList: fake('dropList') },
    thinking: { warm: fake('warm', Promise.resolve()) },
    plans: { inSight: fake('inSight') },
    board: { view: fake('view', 'the board'), windowClosed: fake('windowClosed') },
    acts: { approve: fake('approve', ''), act: fake('act', Promise.resolve('')) },
    thinkers: { allowed: fake('allowed', ['a thinker']), disallow: fake('disallow') },
    commands: { answer: fake('answer') },
    engines: {
      status: fake('status', Promise.resolve({ engines })),
      download: fake('download', Promise.resolve(null)),
      cancel: fake('cancel'),
      remove: async (id) => {
        calls.push(['remove', id]);
        if (id === 'busy') throw new Error('It is in use');
      },
    },
    keepClosed: fake('keepClosed', Promise.resolve()),
    saveSettings: fake('save', Promise.resolve()),
    setup: { state: fake('state', Promise.resolve('the models')), download: fake('model', Promise.resolve()), cancel: fake('cancelModel'), tryIt: fake('try', Promise.resolve('tried')) },
  });
  /** What the calls of `doing` reached. */
  const reached = async (doing) => {
    calls.length = 0;
    const answer = await doing();
    return [answer, ...calls];
  };
  return { computer, reached };
}

test('what is typed goes as what a device says, cut to what the window takes, and a press picks', async () => {
  const { computer, reached } = door();
  assert.deepEqual(await reached(() => computer.say('  open the tests ', 7)), [undefined, ['said', 'open the tests', 7, 'device']]);
  assert.deepEqual(await reached(() => computer.say(' \n ', 7)), [undefined]);
  const [, [, long]] = await reached(() => computer.say('x'.repeat(5000), 7));
  assert.equal(long.length, 4000);
  assert.deepEqual(await reached(() => computer.pick(3, 2)), [true, ['pick', 3, 2, 'hand']]);
  assert.deepEqual(await reached(() => computer.turns()), [['a turn'], ['turns']]);
});

test('the panel and the board reach the voice as their window does', async () => {
  const { computer, reached } = door();
  const exact = { id: 'p1', revision: 1, hash: 'h' };
  for (const [doing, ...expected] of [
    [() => computer.listInSight(3, true), undefined, ['listInSight', 3, 0, true]],
    [() => computer.stopThinking(), undefined, ['stopThinking']],
    [() => computer.opened(), undefined, ['warm']],
    [() => computer.closed(), undefined, ['dropList'], ['windowClosed']],
    [() => computer.board(), 'the board', ['view']],
    [() => computer.planInSight(exact, false), undefined, ['inSight', exact, 0, false]],
    [() => computer.approve(exact, 'guide'), '', ['approve', exact, 'guide']],
    [() => computer.act({ act: 'stop', more: 1 }), '', ['act', { act: 'stop' }]],
    [() => computer.act({ act: 'change', wanted: ' ' }), 'It was not done.'],
    [() => computer.thinkers(), ['a thinker'], ['allowed']],
    [() => computer.disallow('claude'), undefined, ['disallow', 'claude']],
    [() => computer.answerCommand(4, 'in-sidebar'), undefined, ['answer', 4, 'in-sidebar']],
    [() => computer.localModel(), 'the models', ['state']],
    [() => computer.downloadModel('m'), undefined, ['model', 'm']],
    [() => computer.cancelModelDownload(), undefined, ['cancelModel']],
    [() => computer.tryModel(), 'tried', ['try']],
  ]) {
    assert.deepEqual(await reached(doing), expected, String(doing));
  }
});

test('before an engine changes, always listening that does not hear is turned off', async () => {
  const engines = [
    { id: 'there', state: 'ready' },
    { id: 'away', state: 'missing' },
    { id: 'shared', state: 'missing', sharedBy: { app: 'Another app', toDownload: 1 } },
  ];
  const { computer, reached } = door({ engines });
  assert.deepEqual(await reached(() => computer.speech()), [{ engines }, ['status']]);
  assert.deepEqual(await reached(() => computer.downloadEngine('away')), [{ error: null }, ['keepClosed'], ['download', 'away']]);
  assert.deepEqual(await reached(() => computer.cancelDownload('away')), [undefined, ['cancel', 'away']]);
  assert.deepEqual(await reached(() => computer.deleteEngine('there')), [{ error: null }, ['keepClosed'], ['remove', 'there']]);
  assert.deepEqual(await reached(() => computer.deleteEngine('busy')), [{ error: 'It is in use' }, ['keepClosed'], ['remove', 'busy']]);
  assert.deepEqual(await reached(() => computer.useEngine('there')), [{ error: null }, ['status'], ['keepClosed'], ['save', { voiceEngine: 'there' }]]);
  assert.deepEqual(await reached(() => computer.useEngine('shared')), [{ error: null }, ['status'], ['keepClosed'], ['download', 'shared']]);
  assert.deepEqual(await reached(() => computer.useEngine('away')), [{ error: 'Download it first.' }, ['status']]);
  assert.deepEqual(await reached(() => computer.useEngine('nobody')), [{ error: 'The computer has no such engine.' }, ['status']]);
});
