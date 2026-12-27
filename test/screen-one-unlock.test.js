// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question of the system at a time (src/main/screen/gate.ts): with two, the
// card would show one code and the Mac another, and the user, who cancels what
// has another code, would cancel their own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lookingWorld, saying } = require('../testing/screen-looks');
const srcPaths = require('../testing/paths');

const { NotUnlocked } = require(srcPaths.file('src/main/screen/unlock'));

const settled = async () => {
  for (let turn = 0; turn < 10; turn += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

/** Two sessions that look at the same time at a screen that is locked with a code, new at each asking. */
function twoLooks() {
  const app = lookingWorld();
  const state = { isUnlocked: false, codes: 0, asked: [], answers: [] };
  app.eyes.unlockCode = () => {
    if (state.isUnlocked) return null;
    state.codes += 1;
    return String(state.codes).padStart(3, '0');
  };
  app.eyes.open = (_wanted, code) =>
    code === null
      ? Promise.resolve()
      : new Promise((resolve, reject) => {
          state.answers.push((yes) => {
            if (yes) {
              state.isUnlocked = true;
              resolve();
            } else reject(new NotUnlocked());
          });
        });
  const begin = (id) => {
    const looker = {
      ...app.looker,
      id,
      allow: (_wanted, { code }) => {
        state.asked.push([id, code]);
        return Promise.resolve();
      },
    };
    const ending = new AbortController();
    const looked = app.looks.look(looker, {}, ending.signal);
    looked.catch(() => {});
    return { looked, ending };
  };
  return { ...app, state, begin };
}

test('who comes while the system asks waits for that answer, and is asked with no code once it is unlocked', async () => {
  const { state, begin } = twoLooks();
  const [first, second] = [begin('s1'), begin('s2')];
  await settled();
  assert.deepEqual(state.asked, [['s1', '001']]);
  state.answers[0](true);
  await Promise.all([first.looked, second.looked]);
  assert.deepEqual(state.asked, [
    ['s1', '001'],
    ['s2', null],
  ]);
});

test('when the user cancels it, the next one has a code of its own, one at a time again', async () => {
  const { state, begin } = twoLooks();
  const [first, second, third] = [begin('s1'), begin('s2'), begin('s3')];
  await settled();
  state.answers[0](false);
  await assert.rejects(first.looked, saying(/did not unlock/));
  await settled();
  assert.equal(state.asked.length, 2);
  assert.equal(state.answers.length, 2);
  state.answers[1](true);
  await Promise.all([second.looked, third.looked]);
  assert.deepEqual(
    state.asked.map(([, code]) => code === null),
    [false, false, true],
  );
});

test('who waits is not left waiting when their call ends, or when all is stopped', async () => {
  const { state, begin, looks } = twoLooks();
  const [first, second, third] = [begin('s1'), begin('s2'), begin('s3')];
  await settled();
  second.ending.abort();
  await assert.rejects(second.looked, saying(/cancelled/));
  looks.stop();
  await assert.rejects(third.looked, saying(/cancelled/));
  assert.deepEqual(state.asked, [['s1', '001']]);
  state.answers[0](false);
  await assert.rejects(first.looked, saying(/did not unlock/));
});

test('after two in a row that the user cancelled, who waited is not asked either', async () => {
  const { state, begin } = twoLooks();
  const looks = ['s1', 's2', 's3'].map(begin);
  await settled();
  state.answers[0](false);
  await settled();
  state.answers[1](false);
  await assert.rejects(looks[2].looked, saying(/twice, so nobody looks at it now/));
  assert.equal(state.asked.length, 2);
});

test('where the system asks nothing, nobody waits for the answer to another', async () => {
  const { state, looks, looker } = twoLooks();
  state.isUnlocked = true;
  const asked = [];
  for (const id of ['s1', 's2'])
    looks
      .look(
        {
          ...looker,
          id,
          allow: () => {
            asked.push(id);
            return new Promise(() => {});
          },
        },
        {},
      )
      .catch(() => {});
  await settled();
  assert.deepEqual(asked, ['s1', 's2']);
});

test('a call that ended just before it would wait does not wait', async () => {
  const { state, begin, eyes } = twoLooks();
  const first = begin('s1');
  await settled();
  const second = begin('s2');
  const { windows } = eyes;
  eyes.windows = () => {
    second.ending.abort();
    return windows();
  };
  await assert.rejects(second.looked, saying(/cancelled/));
  state.answers[0](true);
  eyes.windows = windows;
  await first.looked;
});
