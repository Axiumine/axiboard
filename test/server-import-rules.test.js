// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// .dependency-cruiser.cjs: a view of Axiboard Server reaches the engine through its Link alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../.dependency-cruiser.cjs');

const rule = config.forbidden.find((one) => one.name === 'server-interface-not-to-engine');
// eslint-disable-next-line security/detect-non-literal-regexp -- the patterns of this repository's own config, no user's text
const matches = (pattern, path) => new RegExp(String(pattern)).test(path); // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- the same

test('the interface of the server is kept from the engine, Electron and child processes', () => {
  assert.ok(rule);
  for (const from of ['server/src/ui/kit.ts', 'server/src/views/git/index.ts']) assert.equal(matches(rule.from.path, from), true, from);
  for (const from of ['server/src/engine/start.ts', 'server/src/electron/app.ts', 'src/main/main.ts']) assert.equal(matches(rule.from.path, from), false, from);
  for (const to of ['src/main/remote-api.ts', 'src/workers/search-files.ts', 'electron', 'node_modules/electron/index.js', 'child_process', 'node:child_process']) {
    assert.equal(matches(rule.to.path, to), true, to);
    assert.equal(matches(config.options.includeOnly, to), true, `${to} is in the graph`);
  }
  for (const to of ['shared/src/diff.ts', 'server/src/link/link.ts', 'node_modules/react/index.js']) assert.equal(matches(rule.to.path, to), false, to);
});
