// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What the app still asks of another program as it quits (src/main/app/last-request.ts): the app waits for it half a
// second at most, with the database still open, and not at all when there is nothing to ask.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const srcPaths = require('../testing/paths');

const { lastRequest } = require(srcPaths.file('src/main/app/last-request'));

/** The quit of an app that asks this: what came of it, in order. */
function quitting(ask) {
  const did = [];
  const request = lastRequest(ask);
  const end = () => {
    request.end(
      {
        preventDefault: () => {
          did.push('held');
        },
      },
      () => {
        did.push('closed');
      },
      () => {
        did.push('gone');
      },
    );
  };
  return { did, request, end };
}

test('with nothing to ask the app quits as ever, at once, also when no quit was seen to begin', () => {
  const { did, request, end } = quitting(() => null);
  end();
  request.begin();
  end();
  assert.deepEqual(did, ['closed', 'closed']);
});

test('what was answered while the windows closed holds nothing', async () => {
  const { did, request, end } = quitting(() => Promise.resolve());
  request.begin();
  await delay(1);
  end();
  assert.deepEqual(did, ['closed']);
});

test('what is still asked is waited for, then the rest closes and the app is gone', async () => {
  const asked = Promise.withResolvers();
  const { did, request, end } = quitting(() => asked.promise);
  request.begin();
  end();
  await delay(20);
  assert.deepEqual(did, ['held'], 'the database is open for a session that ends meanwhile');
  asked.resolve();
  await delay(1);
  assert.deepEqual(did, ['held', 'closed', 'gone']);
});

test('one that never answers is waited for half a second from the start of the quit, and no longer', async () => {
  const { did, request, end } = quitting(() => new Promise(() => {}));
  const start = performance.now();
  request.begin();
  await delay(200);
  end();
  while (did.length < 3 && performance.now() - start < 60_000) await delay(5);
  const took = performance.now() - start;
  assert.deepEqual(did, ['held', 'closed', 'gone']);
  assert.ok(took >= 495, `${took} ms`);
});
