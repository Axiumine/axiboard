// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words and lists of the agents' shared modules that both apps show as they are: none is missing or empty.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const MODULES = [
  'actions-commands',
  'actions-keys',
  'actions-model',
  'actions-start',
  'actions-text',
  'ask-model',
  'away-trials',
  'away-unattended',
  'knowledge-memory',
  'knowledge-skills',
  'learn-package',
  'learn-words',
  'quality-checks',
  'quality-words',
  'roster-list',
  'roster-settings',
  'words-context',
  'words-draft',
  'words-overview',
];

/** Every string and number in a value, whatever holds it. */
function leaves(value) {
  if (value === null || typeof value !== 'object') return [value];
  return Object.values(value).flatMap(leaves);
}

for (const name of MODULES) {
  test(`agents-${name}: what it exports is there, and no word of it is left empty`, () => {
    const exported = Object.entries(require(paths.file(`shared/src/agents-${name}.ts`)));
    assert.ok(exported.length > 0);
    for (const [key, value] of exported) {
      assert.notEqual(value, undefined, key);
      if (typeof value === 'function') continue;
      // A blank form, the value of "none" in a list and the start of the list of keys are empty on purpose.
      if (/^BLANK_|^PERMISSIONS$|^COMMANDS$/.test(key)) continue;
      for (const leaf of leaves(value)) assert.notEqual(leaf, '', key);
    }
  });
}
