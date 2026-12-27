// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentRunner, PROVIDER_NAMES, stageProvider } = require('../src/main/factory/agent-run');

const spec = (provider) => ({ provider, mode: 'judge', cwd: '/w', prompt: 'p', model: 'm', jsonSchema: '{}', maxBudgetUsd: 1, addDirs: [], env: {}, launch: null, timeoutMs: 1000 });

test('each spec goes to the runner of its provider', async () => {
  const seen = [];
  const runner = createAgentRunner({
    claude: async (s) => {
      seen.push(['claude', s.prompt]);
      return { ok: true, provider: 'claude' };
    },
    codex: async (s) => {
      seen.push(['codex', s.prompt]);
      return { ok: true, provider: 'codex' };
    },
  });
  assert.equal((await runner(spec('claude'))).provider, 'claude');
  assert.equal((await runner(spec('codex'))).provider, 'codex');
  assert.deepEqual(seen, [
    ['claude', 'p'],
    ['codex', 'p'],
  ]);
});

test('a provider with no runner here fails in plain words, without running anything', async () => {
  const result = await createAgentRunner({})(spec('opencode'));
  assert.deepEqual(result, {
    ok: false,
    structured: null,
    costUsd: 0,
    sessionId: null,
    denials: [],
    durationMs: 0,
    error: 'OpenCode cannot run stages on this computer.',
    timedOut: false,
    cancelled: false,
    provider: 'opencode',
    errorKind: 'other',
  });
  assert.equal(PROVIDER_NAMES.codex, 'Codex');
});

test('the builder runs on OpenCode only under a consent that was given for it', () => {
  const base = { providers: { build: 'opencode', review: 'opencode' }, providerConsents: { opencode: '2026-12-18T00:00:00.000Z' } };
  assert.deepEqual(stageProvider(base, 'build', 'sonnet'), { provider: 'claude', model: 'sonnet' });
  assert.equal(stageProvider(base, 'review', 'opus').provider, 'opencode');
  const again = { ...base, providerConsents: { ...base.providerConsents, opencodeBuilder: '2026-12-18T00:00:00.000Z' } };
  assert.equal(stageProvider(again, 'build', 'sonnet').provider, 'opencode');
});

test('a stage runs on the chosen provider only with the project consent, else on Claude Code and its model', () => {
  const base = { providers: { build: 'codex', review: 'opencode', intake: 'claude' }, providerModels: { build: 'gpt-x' } };
  assert.deepEqual(stageProvider(base, 'build', 'sonnet'), { provider: 'claude', model: 'sonnet' });
  const consented = { ...base, providerConsents: { codex: '2026-12-18T00:00:00.000Z', opencode: '2026-12-18T00:00:00.000Z' } };
  assert.deepEqual(stageProvider(consented, 'build', 'sonnet'), { provider: 'codex', model: 'gpt-x' });
  assert.deepEqual(stageProvider(consented, 'review', 'opus'), { provider: 'opencode', model: '' });
  assert.deepEqual(stageProvider(consented, 'intake', 'opus'), { provider: 'claude', model: 'opus' });
  assert.deepEqual(stageProvider({}, 'spec', 'opus'), { provider: 'claude', model: 'opus' });
});
