// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The order of the pinned files and projects of the Files tab, from a paired device (src/main/remote-pinned-files.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createPinnedFiles } = require(srcPaths.file('remote-pinned-files'));

function setup() {
  const made = [];
  const turns = [];
  const localMethods = createPinnedFiles({
    inTurn: (apply) => {
      turns.push(apply);
      return apply();
    },
    change: (...asked) => {
      made.push(asked);
      return { opened: [], pinned: [], pinnedProjects: [] };
    },
  });
  return { made, turns, api: createRemoteApi({ getHandler: () => null, localMethods }) };
}

test('each change reaches the lists in its turn, and answers with them', async () => {
  const { made, turns, api } = setup();
  const asked = [
    ['move-pinned-file', '/docs/a.md', 2],
    ['set-files-project-pinned', '-work-web', true],
    ['move-pinned-files-project', '-work-web', 0],
  ];
  for (const [method, ...params] of asked) assert.deepEqual(await api.call(method, params), { result: { opened: [], pinned: [], pinnedProjects: [] } });
  assert.deepEqual(made, asked);
  assert.equal(turns.length, 3);
});

test('a place, a file or a group that is none is refused before the lists are touched', async () => {
  const { made, api } = setup();
  const wrong = [
    ['move-pinned-file', 'docs/a.md', 1],
    ['move-pinned-file', '/docs/a.md', -1],
    ['move-pinned-file', '/docs/a.md', 1.5],
    ['move-pinned-file', '/docs/a.md'],
    ['set-files-project-pinned', '', true],
    ['set-files-project-pinned', '-work-web', 1],
    ['move-pinned-files-project', 7, 0],
    ['move-pinned-files-project', '-work-web', '0'],
  ];
  for (const [method, ...params] of wrong) assert.match((await api.call(method, params)).error, /Wrong parameter/, `${method} ${JSON.stringify(params)}`);
  assert.deepEqual(made, []);
});
