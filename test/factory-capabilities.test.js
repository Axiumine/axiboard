// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-capabilities.ts: what each provider can do, and the places that read it instead of a provider's name.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { capabilitiesOf } = require(srcPaths.file('shared/src/factory-capabilities'));
const { normalizeFactorySettings } = require(srcPaths.file('src/common/factory/settings'));

test('every provider says what it can do: Claude Code everything, Codex and OpenCode everything but the graph', () => {
  assert.deepEqual(capabilitiesOf('claude'), { resume: true, canCommit: true, graph: true, readOnlyJudge: true });
  assert.deepEqual(capabilitiesOf('codex'), { resume: true, canCommit: true, graph: false, readOnlyJudge: true });
  assert.deepEqual(capabilitiesOf('opencode'), { resume: true, canCommit: true, graph: false, readOnlyJudge: true });
});

test('every provider that is offered may be the builder of the settings', () => {
  const settings = normalizeFactorySettings({ opencodeOffered: true, providers: { build: 'opencode', intake: 'opencode', review: 'codex', spec: 'claude' } });
  assert.deepEqual(settings.providers, { intake: 'opencode', build: 'opencode', review: 'codex', spec: 'claude' });
  assert.deepEqual(normalizeFactorySettings({ providers: { build: 'opencode' } }).providers, undefined);
});
