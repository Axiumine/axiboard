// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// listenOnBothWindows / listenOnThisWindow with a page whose `window` has no
// `.document` of its own (the node tests fake `window` and `document` as two
// globals): the document listeners go on the global document, as the bare
// `document.addEventListener` they replace did.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const owner = require(srcPaths.file('src/renderer/views/sidebar/owner-document.tsx'));

function withFakePage(run) {
  const calls = [];
  const had = { window: 'window' in global, document: 'document' in global };
  const before = { window: global.window, document: global.document };
  global.window = {};
  global.document = {
    addEventListener: (type, fn, options) => calls.push(['add', type, options && options.capture]),
    removeEventListener: (type, fn, options) => calls.push(['remove', type, options && options.capture]),
  };
  try {
    run(calls);
  } finally {
    for (const name of ['window', 'document']) {
      if (had[name]) global[name] = before[name];
      else delete global[name];
    }
  }
}

test('listenOnBothWindows on the document uses the global document when window has none, and stops cleanly', () => {
  withFakePage((calls) => {
    const stop = owner.listenOnBothWindows('document', 'keydown', () => {}, { capture: true });
    assert.deepEqual(calls, [['add', 'keydown', true]]);
    stop();
    assert.deepEqual(calls.slice(1), [['remove', 'keydown', true]]);
  });
});

test('listenOnThisWindow on the document uses the global document when window has none', () => {
  withFakePage((calls) => {
    const stop = owner.listenOnThisWindow('document', 'keydown', () => {});
    stop();
    assert.deepEqual(
      calls.map((call) => call.slice(0, 2)),
      [
        ['add', 'keydown'],
        ['remove', 'keydown'],
      ],
    );
  });
});
