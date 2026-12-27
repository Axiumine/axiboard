// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-api.ts that test/remote-api.test.js leaves out: the size a phone may upload, and a
// handler that fails with something that has no message.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi, MAX_PHONE_UPLOAD_BYTES } = require(srcPaths.file('remote-api'));

test('a phone may upload 8 MiB at most', () => {
  assert.equal(MAX_PHONE_UPLOAD_BYTES, 8 * 1024 * 1024);
});

test('a handler that fails with no message, with a text, or with nothing is still an error reply', async () => {
  const failures = [new Error(''), 'plain text', null];
  for (const [index, failure] of failures.entries()) {
    const api = createRemoteApi({
      getHandler: () => ({
        fn: () => {
          throw failure;
        },
      }),
    });
    assert.deepEqual(await api.call('get-stats'), { error: ['Error', 'plain text', 'null'][index] });
  }
});
