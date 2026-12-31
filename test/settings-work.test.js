// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work (settings-work.ts): the fields of the
// two roles in the shared catalog, what a save of one of them changes in the
// others (a model never outlives its provider), and what is refused.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const M = require(srcPaths.file('shared/src/settings-model'));
const Work = require(srcPaths.file('shared/src/settings-work'));
const { SETTING_DEFAULTS } = require(srcPaths.file('src/main/app/setting-defaults'));

const SECTION = 'Who does the work';
const KEYS = ['workReasoningProvider', 'workReasoningModel', 'workReasoningEffort', 'workSessionsProvider', 'workSessionsModel', 'workSessionsEffort'];
const field = (key) => M.FIELDS.find((f) => f.key === key);

test('the catalog has the two roles, right after the CLIs, each with a provider, a model and an effort', () => {
  const agents = M.FIELDS.filter((f) => f.tab === 'agents');
  assert.deepEqual(
    agents.slice(1, 7).map((f) => [f.key, f.section]),
    KEYS.map((key) => [key, SECTION]),
  );
  assert.equal(agents[0].key, 'disabledHarnesses');
  for (const key of KEYS) assert.deepEqual([field(key).folder, SETTING_DEFAULTS[key]], [false, field(key).default], key);
});

test('reasoning starts on the local model, the started sessions on the settings of the folder', () => {
  assert.deepEqual([field('workReasoningProvider').default, field('workSessionsProvider').default], ['local', '']);
  assert.deepEqual(
    field('workReasoningProvider').choices.map((c) => c.value),
    ['local', 'claude', 'codex', 'opencode'],
  );
  assert.deepEqual(
    field('workSessionsProvider').choices.map((c) => c.value),
    ['', 'claude', 'codex', 'opencode'],
  );
  for (const value of ['', 'gemini', null]) assert.equal(M.validateGlobalPatch({ workReasoningProvider: value }).ok, false, String(value));
  for (const value of ['local', null]) assert.equal(M.validateGlobalPatch({ workSessionsProvider: value }).ok, false, String(value));
  assert.equal(M.validateFolderPatch({ workSessionsProvider: 'codex' }).ok, false, 'a folder has none of its own');
});

test('what is saved for a role, as text: the defaults for what is not, or is not text', () => {
  assert.deepEqual(Work.workChoice('workReasoning', {}), { provider: 'local', model: '', effort: '' });
  assert.deepEqual(Work.workChoice('workSessions', {}), { provider: '', model: '', effort: '' });
  assert.deepEqual(Work.workChoice('workSessions', { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high', workReasoningModel: 'x' }), { provider: 'codex', model: 'gpt-a', effort: 'high' });
  assert.deepEqual(Work.workChoice('workSessions', { workSessionsProvider: 'gemini', workSessionsModel: 3, workSessionsEffort: null }), { provider: '', model: '', effort: '' });
});

const CODEX = { workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };

test('another provider takes the model and the effort of the one before away', () => {
  assert.deepEqual(Work.workPatch(CODEX, { workSessionsProvider: 'claude' }), { ok: true, patch: { workSessionsProvider: 'claude', workSessionsModel: '', workSessionsEffort: '' } });
  assert.deepEqual(Work.workPatch(CODEX, { workSessionsProvider: '' }), { ok: true, patch: { workSessionsProvider: '', workSessionsModel: '', workSessionsEffort: '' } });
  assert.deepEqual(Work.workPatch(CODEX, { workSessionsProvider: 'claude', workSessionsModel: 'opus' }), { ok: true, patch: { workSessionsProvider: 'claude', workSessionsModel: 'opus', workSessionsEffort: '' } });
  assert.deepEqual(Work.workPatch(CODEX, { workSessionsProvider: 'codex' }), { ok: true, patch: { workSessionsProvider: 'codex' } }, 'the same one changes nothing');
  assert.deepEqual(Work.workPatch(CODEX, { workReasoningProvider: 'claude' }), { ok: true, patch: { workReasoningProvider: 'claude', workReasoningModel: '', workReasoningEffort: '' } }, 'one role leaves the other alone');
});

test('a patch of other settings goes through as it is', () => {
  const patch = { visibleSessionCount: 3 };
  assert.deepEqual(Work.workPatch(CODEX, patch), { ok: true, patch });
});

test('an effort of OpenCode belongs to its model, and goes with it', () => {
  const now = { workSessionsProvider: 'opencode', workSessionsModel: 'a/b', workSessionsEffort: 'high' };
  assert.deepEqual(Work.workPatch(now, { workSessionsModel: 'a/c' }), { ok: true, patch: { workSessionsModel: 'a/c', workSessionsEffort: '' } });
  assert.deepEqual(Work.workPatch(now, { workSessionsModel: 'a/b' }), { ok: true, patch: { workSessionsModel: 'a/b' } });
  assert.deepEqual(Work.workPatch(now, { workSessionsModel: 'a/c', workSessionsEffort: 'low' }).patch, { workSessionsModel: 'a/c', workSessionsEffort: 'low' });
  assert.deepEqual(Work.workPatch(CODEX, { workSessionsModel: 'gpt-b' }), { ok: true, patch: { workSessionsModel: 'gpt-b' } }, 'the others have one list for all');
});

test('a model written by hand is taken, when it can be the name of one', () => {
  const save = (provider, model) => Work.workPatch({ workReasoningProvider: provider }, { workReasoningModel: model });
  for (const [provider, model] of [
    ['local', 'qwen3.5:4b'],
    ['claude', 'claude-next-9[1m]'],
    ['codex', 'gpt-of-tomorrow'],
    ['opencode', 'some/model'],
    ['claude', ''],
  ]) {
    assert.equal(save(provider, model).ok, true, `${provider} ${model}`);
  }
  assert.deepEqual(save('claude', 'two words'), { ok: false, error: '“two words” cannot be the name of a model.' });
  assert.deepEqual(save('codex', '--yolo'), { ok: false, error: '“--yolo” cannot be the name of a model.' });
  assert.deepEqual(save('opencode', 'sonnet'), { ok: false, error: 'OpenCode names a model as provider/model.' });
});

test("an effort must be one of the provider's", () => {
  const save = (now, effort) => Work.workPatch(now, { workSessionsEffort: effort });
  assert.equal(save(CODEX, 'ultra').ok, true);
  assert.deepEqual(save({ workSessionsProvider: 'claude' }, 'ultra'), { ok: false, error: 'The effort of Claude Code is one of low, medium, high, xhigh, max.' });
  const opencode = { workSessionsProvider: 'opencode', workSessionsModel: 'a/b' };
  assert.equal(save(opencode, 'thinking-more').ok, true);
  assert.deepEqual(save(opencode, 'a b'), { ok: false, error: '“a b” cannot be the name of an effort.' });
  assert.deepEqual(save({ workSessionsProvider: 'opencode' }, 'high'), { ok: false, error: 'Choose the model first: with OpenCode, an effort belongs to a model.' });
  assert.deepEqual(Work.workPatch({}, { workReasoningEffort: 'high' }), { ok: false, error: 'The local model takes no effort.' });
});

test('without a provider there is no model and no effort to choose', () => {
  const first = { ok: false, error: 'Choose who does it first.' };
  assert.deepEqual(Work.workPatch({}, { workSessionsModel: 'opus' }), first);
  assert.deepEqual(Work.workPatch({}, { workSessionsEffort: 'high' }), first);
  assert.equal(Work.workPatch({}, { workSessionsModel: '' }).ok, true);
});

test('what is saved can be mended one field at a time, whatever the others hold', () => {
  const broken = { workSessionsProvider: 'claude', workSessionsModel: 'two words', workSessionsEffort: 'gone' };
  assert.equal(Work.workPatch(broken, { workSessionsModel: 'opus' }).ok, true);
  assert.equal(Work.workPatch(broken, { workSessionsEffort: '' }).ok, true);
});
