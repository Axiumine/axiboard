// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-stage-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { draftOf } = require(paths.file('shared/src/factory-settings-draft'));
const { chooseStageProvider, setCodexModel, setOpenRouterModel, setStageAlias, stageRows } = require(paths.file('shared/src/factory-stage-rows'));

const consents = { codex: '2026-12-18T10:00:00.000Z', opencode: '2026-12-18T10:00:00.000Z', opencodeBuilder: '2026-12-18T10:00:00.000Z' };
const settings = (over = {}) => ({ ...defaultFactorySettings(), opencodeOffered: true, providerConsents: consents, ...over });
const status = { codex: { available: true, version: '1', auth: 'chatgpt', supported: true }, opencode: { available: true, version: '1' }, openrouterKey: false };
const draft = (over = {}) => ({ ...draftOf(settings(), [], []), ...over });
const rows = (d, s = settings(), p = status) => stageRows(d, s, p);
describe('stageRows', () => {
  it('has a row for each stage, with what the stage is for', () => {
    assert.deepStrictEqual(
      rows(draft()).map((row) => row.stage),
      ['intake', 'spec', 'build', 'review', 'approve'],
    );
    assert.match(rows(draft())[0]?.help, /Decides whether and how much to build/);
  });
  it('puts a stage on Claude Code unless the draft says another, with its model and the one it starts with marked', () => {
    const [intake] = rows(draft());
    assert.strictEqual(intake?.provider, 'claude');
    assert.deepStrictEqual(intake?.control, {
      kind: 'claude',
      value: 'opus',
      options: [
        { key: 'haiku', label: 'haiku' },
        { key: 'sonnet', label: 'sonnet' },
        { key: 'opus', label: 'opus (default)' },
        { key: 'fable', label: 'fable' },
      ],
    });
  });
  it('leaves the models of the reviewers to their roles', () => {
    assert.deepStrictEqual(rows(draft())[3]?.control, { kind: 'review', text: 'Each reviewer keeps its Claude model' });
  });
  it('lets a stage on Codex take any model, with suggestions and a placeholder for its own default', () => {
    const [intake] = rows(draft({ providers: { intake: 'codex' }, providerModels: { intake: 'gpt-5.5' } }));
    assert.deepStrictEqual(intake?.control, { kind: 'codex', value: 'gpt-5.5', placeholder: 'Codex default', suggestions: ['gpt-6-luna', 'gpt-5.5', 'gpt-6.2-sol'] });
    assert.partialDeepStrictEqual(rows(draft({ providers: { intake: 'codex' } }))[0]?.control, { kind: 'codex', value: '' });
  });
  it('lets a stage on OpenCode pick a model from the list of OpenRouter', () => {
    const picked = rows(draft({ providers: { spec: 'opencode' }, providerModels: { spec: 'openrouter/acme/coder' } }))[1];
    assert.deepStrictEqual(picked?.control, { kind: 'opencode', value: 'openrouter/acme/coder', label: 'openrouter/acme/coder', current: 'acme/coder' });
    assert.deepStrictEqual(rows(draft({ providers: { spec: 'opencode' } }))[1]?.control, { kind: 'opencode', value: undefined, label: 'Choose a model...', current: null });
  });
  it('offers each provider with the reason it cannot be chosen', () => {
    const [intake, , build] = rows(draft(), settings({ providerConsents: undefined }));
    assert.deepStrictEqual(intake?.choices, [
      { key: 'claude', label: 'Claude Code' },
      { key: 'codex', label: 'Codex', disabled: true, reason: 'Allow Codex for this project first, in the Providers section' },
      { key: 'opencode', label: 'OpenCode', disabled: true, reason: 'Allow OpenCode for this project first, in the Providers section' },
    ]);
    assert.deepStrictEqual(
      build?.choices.map((choice) => choice.key),
      ['claude', 'codex', 'opencode'],
    );
  });
  it('says, where the builder is set to OpenCode, that a free model does not reach the end of a job', () => {
    assert.match(rows(draft({ providers: { build: 'opencode' } }))[2]?.note, /A free model does not reach the end of a job/);
    assert.strictEqual(rows(draft({ providers: { spec: 'opencode' } }))[1]?.note, undefined);
    assert.strictEqual(rows(draft())[2]?.note, undefined);
  });
  it('offers no OpenCode until the project offers it', () => {
    assert.deepStrictEqual(
      rows(draft(), settings({ opencodeOffered: false }))[0]?.choices.map((choice) => choice.key),
      ['claude', 'codex'],
    );
  });
  it('keeps selectable the provider a stage is already set to, whatever has changed since', () => {
    const [intake] = rows(draft({ providers: { intake: 'codex' } }), settings(), { ...status, codex: { available: false, version: null, auth: null, supported: false } });
    assert.partialDeepStrictEqual(intake?.choices[1], { key: 'codex', reason: 'Codex is not installed on this computer' });
    assert.strictEqual(intake?.choices[1]?.disabled, undefined);
  });
});
describe('what the controls change', () => {
  it('choosing a provider clears the model of the stage', () => {
    const d = draft({ providers: { build: 'codex' }, providerModels: { build: 'gpt-5.5' } });
    assert.deepStrictEqual(chooseStageProvider(d, 'build', 'claude'), { providers: {}, providerModels: {} });
    assert.deepStrictEqual(chooseStageProvider(d, 'build', 'opencode'), { providers: { build: 'opencode' }, providerModels: {} });
  });
  it('a Claude model is set on the four stages that have one', () => {
    assert.deepStrictEqual(setStageAlias(draft(), 'spec', 'haiku'), { models: { intake: 'opus', spec: 'haiku', build: 'sonnet', approve: 'opus' } });
  });
  it("the model of a stage on Codex is typed, and blank is Codex's own default", () => {
    assert.deepStrictEqual(setCodexModel(draft(), 'build', 'gpt-5.5'), { providerModels: { build: 'gpt-5.5' } });
    assert.deepStrictEqual(setCodexModel(draft({ providerModels: { build: 'gpt-5.5' } }), 'build', ''), { providerModels: {} });
  });
  it('the model of a stage on OpenCode is the one picked, with the prefix of OpenRouter', () => {
    assert.deepStrictEqual(setOpenRouterModel(draft(), 'review', 'acme/coder'), { providerModels: { review: 'openrouter/acme/coder' } });
  });
});
