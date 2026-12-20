// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-capabilities.ts: what each provider can do, and the places that read it instead of a provider's name.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { capabilitiesOf } = require(srcPaths.file('shared/src/factory-capabilities'));
const { normalizeFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

test('every provider says what it can do: Claude Code everything, Codex everything but the graph, OpenCode only to judge', () => {
  assert.deepEqual(capabilitiesOf('claude'), { resume: true, canCommit: true, graph: true, readOnlyJudge: true });
  assert.deepEqual(capabilitiesOf('codex'), { resume: true, canCommit: true, graph: false, readOnlyJudge: true });
  assert.deepEqual(capabilitiesOf('opencode'), { resume: false, canCommit: false, graph: false, readOnlyJudge: true });
});

test('a provider that cannot commit is never kept as the builder of the settings, and judges stay', () => {
  const settings = normalizeFactorySettings({ opencodeOffered: true, providers: { build: 'opencode', intake: 'opencode', review: 'codex', spec: 'claude' } });
  assert.deepEqual(settings.providers, { intake: 'opencode', review: 'codex', spec: 'claude' });
  assert.deepEqual(normalizeFactorySettings({ providers: { build: 'codex' } }).providers, { build: 'codex' });
});
