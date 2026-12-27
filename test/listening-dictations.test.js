// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dictation and the page that opened it: what becomes of the words when nobody is there any more, and when the page is gone.
const { EventEmitter } = require('node:events');
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Dictations } = require(srcPaths.file('src/main/listening/dictations'));

const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** The dictations of a page, on a microphone the test speaks for. */
function setUp() {
  const page = Object.assign(new EventEmitter(), {
    sent: [],
    send: (channel, event) => {
      page.sent.push([channel, event]);
    },
  });
  const opened = [];
  const typed = [];
  const open = (handlers) => {
    const one = { ...handlers, finished: 0 };
    opened.push(one);
    return () => {
      one.finished += 1;
    };
  };
  const inSession = {
    session: () => ({}),
    inChat: async () => false,
    inTerminal: async ({ text }) => {
      typed.push(text);
      return { ok: true };
    },
  };
  const dictations = new Dictations({ listener: { openDictation: open, openTest: open }, inSession });
  return { dictations, page, typed, mine: () => opened.at(-1), told: () => page.sent.map(([, event]) => event) };
}

const WHY = 'The screen was locked, and the dictation ended.';

test('cut short, it says why at once, and gives back what still comes instead of writing it with nobody there', async () => {
  for (const request of [{}, { sessionId: 's1' }]) {
    const { dictations, page, typed, mine, told } = setUp();
    const id = dictations.start(page, request);
    if (request.sessionId) mine().onText('prima');
    mine().onCut(WHY);
    assert.deepEqual(told(), [{ id, type: 'kept', text: '', why: WHY }]);
    mine().onText('ancora due parole');
    mine().onEnd(WHY);
    await settled();
    assert.deepEqual(told().slice(1), [
      { id, type: 'kept', text: 'ancora due parole', why: WHY },
      { id, type: 'end', problem: WHY },
    ]);
    assert.deepEqual(typed, request.sessionId ? ['prima'] : [], 'what was said before is where it was meant to go');
  }
});

test('a try from the settings that is cut short only ends: its page shows the words and why', async () => {
  const { dictations, page, mine, told } = setUp();
  const id = dictations.start(page, { isTest: true });
  mine().onCut(WHY);
  mine().onText('prova');
  mine().onEnd(WHY);
  await settled();
  assert.deepEqual(told(), [
    { id, type: 'text', text: 'prova' },
    { id, type: 'end', problem: WHY },
  ]);
});

test('a page that falls, goes to another address or closes ends its dictation, and is told no more', async () => {
  for (const gone of ['render-process-gone', 'did-navigate', 'destroyed']) {
    const { dictations, page, mine, told } = setUp();
    dictations.start(page, {});
    assert.equal(mine().finished, 0);
    page.emit(gone);
    assert.equal(mine().finished, 1, gone);
    mine().onText('tardi');
    mine().onEnd(null);
    await settled();
    assert.deepEqual(told(), [], gone);
  }
});

test('the level goes to the page of a try, which shows it, and to no other', () => {
  const { dictations, page, mine } = setUp();
  const now = { state: { level: 0.4 } };
  dictations.start(page, {});
  dictations.tellTries('listening-changed', now);
  assert.deepEqual(page.sent, []);
  dictations.start(page, { isTest: true });
  dictations.tellTries('listening-changed', now);
  assert.deepEqual(page.sent, [['listening-changed', now]]);
  page.emit('destroyed');
  dictations.tellTries('listening-changed', now);
  mine().onEnd(null);
  dictations.tellTries('listening-changed', now);
  assert.equal(page.sent.length, 1, 'gone, and over');
});

test('nothing of a dictation stays on its page after the end', async () => {
  const { dictations, page, mine } = setUp();
  for (let turn = 0; turn < 20; turn += 1) {
    dictations.start(page, {});
    mine().onEnd(null);
  }
  await settled();
  assert.deepEqual(page.eventNames(), []);
});
