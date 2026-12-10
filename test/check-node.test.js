// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-node.mjs: the Node this repository needs.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'check-node.mjs')).href);

test('a range of a minimum and an upper major', async () => {
  const { satisfies } = await load();
  const range = '>=24.23.0 <25';
  for (const v of ['24.23.0', 'v24.23.0', '24.23.1', '24.99.0']) assert.equal(satisfies(v, range), true, v);
  for (const v of ['24.22.3', '24.0.0', '25.0.0', '26.13.1', '22.99.0']) assert.equal(satisfies(v, range), false, v);
  assert.equal(satisfies('26.13.1', '>=24.23.0'), true);
  assert.throws(() => satisfies('24.23.0', '^24'), /engines\.node/);
});

test('package.json asks for the last Node 24', async () => {
  const { requiredNode, satisfies } = await load();
  assert.equal(requiredNode(), '>=24.23.0 <25');
  assert.equal(satisfies('24.23.0', requiredNode()), true);
  assert.equal(satisfies('26.13.1', requiredNode()), false);
});
