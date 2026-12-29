// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { EXTERNAL_CONFIG_FIELDS, EXTERNAL_CONFIG_FILENAME, summarizeExternalConfig, trustLines } = require('../shared/src/git-graph-trust.ts');

test('only the fields a repository may share are told of, and none when it sets none', () => {
  assert.equal(EXTERNAL_CONFIG_FILENAME, '.axiboard-git-graph.json');
  assert.deepEqual(EXTERNAL_CONFIG_FIELDS, ['issueLinking', 'pullRequestProvider', 'customDisplayName']);
  assert.deepEqual(summarizeExternalConfig({ customDisplayName: 'x', signCommits: true }), { customDisplayName: 'x' });
  assert.equal(summarizeExternalConfig({ signCommits: true }), null);
  assert.equal(summarizeExternalConfig('text'), null);
  assert.equal(summarizeExternalConfig(null), null);
});

test('what trusting would set, a line for each', () => {
  assert.deepEqual(trustLines({ customDisplayName: 'App', issueLinking: { regex: '#(\\d+)', url: 'u/$1' }, pullRequestProvider: { name: 'Gitea' } }), ['Display name: App', 'Issue Linking: #(\\d+) → u/$1', 'Pull Request provider: Gitea']);
  assert.deepEqual(trustLines({ issueLinking: { url: 'u' }, pullRequestProvider: { kind: 'custom' } }), ['Issue Linking: (no regex) → u', 'Pull Request provider: custom']);
  assert.deepEqual(trustLines({ issueLinking: { regex: 'r' }, pullRequestProvider: {} }), ['Issue Linking: r → (no URL)', 'Pull Request provider: (unnamed)']);
  assert.deepEqual(trustLines({ issueLinking: {} }), []);
  assert.deepEqual(trustLines(null), []);
});
