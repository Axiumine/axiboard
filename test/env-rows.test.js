// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { envRows, envNeedsIgnore } = require('../shared/src/env-rows.ts');

test('the rows follow the folders of the project, and only those the computer listed', () => {
  const project = {
    root: '/p',
    folders: [
      { path: '/w/lib', mode: 'in-place' },
      { path: '/w/gone', mode: 'in-place' },
    ],
  };
  const rows = envRows(project, [
    { path: '/w/lib', exists: true },
    { path: '/p', exists: false },
    { path: '/other', exists: true },
  ]);
  assert.deepEqual(rows, [
    { path: '/p', exists: false, label: 'Project' },
    { path: '/w/lib', exists: true, label: 'lib' },
  ]);
  assert.deepEqual(envRows(project, undefined), []);
});

test('a file Git would commit warns', () => {
  assert.equal(envNeedsIgnore({ exists: true, gitIgnored: false }), true);
  assert.equal(envNeedsIgnore({ exists: true, gitIgnored: true }), false);
  assert.equal(envNeedsIgnore({ exists: true, gitIgnored: null }), false);
  assert.equal(envNeedsIgnore({ exists: false, gitIgnored: false }), false);
});
