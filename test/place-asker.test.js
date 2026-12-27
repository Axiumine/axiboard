// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Asking a window where the user is (src/main/app/place-asker.ts): its folder and
// what it has in front, or nothing when it does not answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { PlaceAsker } = require(paths.file('src/main/app/place-asker'));

/** The asker, and a page that answers each question with `answer(id)`'s arguments. */
function setup(answer) {
  const handlers = {};
  const asker = new PlaceAsker(
    {
      on: (channel, run) => {
        handlers[channel] = run;
      },
    },
    20,
  );
  const page = {
    send: (channel, id) => {
      if (channel === 'place-folder-asked' && answer) handlers['answer-place-folder']({}, ...answer(id));
    },
  };
  return { asker, page, ask: () => asker.ask(page), say: (...args) => handlers['answer-place-folder']({}, ...args) };
}

test('a window says its folder and what is in front', async () => {
  const { ask } = setup((id) => [id, '/work/app', { view: 'session', sessionId: 's1', projectId: null, tab: undefined, secret: 'x' }]);
  assert.deepEqual(await ask(), { folder: '/work/app', place: { view: 'session', sessionId: 's1' } });
  assert.deepEqual(await ask(), { folder: '/work/app', place: { view: 'session', sessionId: 's1' } }, 'and again');
});

test('what is not an answer is none', async () => {
  for (const answer of [
    [null, null],
    [7, 'text'],
    ['', { view: 3 }],
    [undefined, { view: 'x'.repeat(201) }],
  ]) {
    const { ask } = setup((id) => [id, ...answer]);
    assert.equal((await ask()).place, null, JSON.stringify(answer));
  }
});

test('what a window has in front: nothing when there is no window', async () => {
  const { asker, page } = setup((id) => [id, null, { view: 'projects' }]);
  const windowOf = (gone) => ({ isDestroyed: () => gone, webContents: page });
  assert.deepEqual(await asker.inFront(windowOf(false)), { view: 'projects' });
  assert.equal(await asker.inFront(windowOf(true)), null);
  assert.equal(await asker.inFront(null), null);
});

test("a window that does not answer in time has no place, and a late answer is nobody's", async () => {
  const { ask, say } = setup(null);
  assert.deepEqual(await ask(), { folder: null, place: null });
  say(1, '/late');
  say(99, '/never asked');
});
