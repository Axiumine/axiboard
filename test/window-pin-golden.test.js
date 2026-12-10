// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden harness on an island component: src/renderer/ui/WindowPin.tsx
// (loaded through tsx, as testing/run-node-tests.mjs runs every test) gives
// the HTML and window.api calls of the legacy pin (tool-window.js on
// stats.html) for the same answers of main, before and after a click.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const golden = require('../testing/golden');
const paths = require('../testing/paths');

const skip = golden.missingDeps();
const GOLDENS = path.join(__dirname, 'fixtures', 'goldens');

/** What main answers: the window's current setting, and what a toggle sets. */
const results = (onTop) => ({
  getWindowOnTop: () => Promise.resolve(onTop),
  setWindowOnTop: (value) => Promise.resolve(value),
});

async function scenario(view, selector) {
  const loaded = view.snapshot(selector);
  await view.click(selector);
  const clicked = view.snapshot(selector);
  await view.click(selector);
  return { loaded, clicked, again: view.snapshot(selector) };
}

test('golden: the React window pin gives the legacy pin\'s HTML and calls', { skip }, async (t) => {
  const React = require('react');
  const { WindowPin } = require(paths.file('src/renderer/ui/WindowPin.tsx'));
  for (const onTop of [false, true]) {
    await t.test(onTop ? 'kept above' : 'not kept above', async () => {
      const legacy = await golden.loadLegacy({ page: 'stats', scripts: ['icons.js', 'tool-window.js'], results: results(onTop) });
      await legacy.settle();
      const pin = legacy.eval('ICONS.pin(14)');
      const expected = await scenario(legacy, '#tool-window-pin');
      assert.deepEqual(legacy.errors, []);
      legacy.close();
      golden.expectGolden(`window-pin-${onTop ? 'above' : 'behind'}`, expected, { dir: GOLDENS });

      const react = await golden.renderReact(React.createElement(WindowPin), { results: results(onTop), globals: { ICONS: { pin: () => pin } } });
      const actual = await scenario(react, '#tool-window-pin');
      await react.unmount();
      golden.matchGolden(`window-pin-${onTop ? 'above' : 'behind'}`, actual, { dir: GOLDENS });
    });
  }
});
