// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import { draftOf, type Draft } from '@axiboard/shared/factory-settings-draft';
import type { FactorySettings, ProviderStatus } from '@axiboard/shared/factory-types';
import { chooseStageProvider, setCodexModel, setOpenRouterModel, setStageAlias, stageRows } from '../settings-stage-model';

const consents = { codex: '2026-12-18T10:00:00.000Z', opencode: '2026-12-18T10:00:00.000Z', opencodeBuilder: '2026-12-18T10:00:00.000Z' };
const settings = (over: Partial<FactorySettings> = {}): FactorySettings => ({ ...defaultFactorySettings(), opencodeOffered: true, providerConsents: consents, ...over });
const status: ProviderStatus = { codex: { available: true, version: '1', auth: 'chatgpt', supported: true }, opencode: { available: true, version: '1' }, openrouterKey: false };
const draft = (over: Partial<Draft> = {}): Draft => ({ ...draftOf(settings(), [], []), ...over });
const rows = (d: Draft, s = settings(), p: ProviderStatus | undefined = status) => stageRows(d, s, p);

describe('stageRows', () => {
  it('has a row for each stage, with what the stage is for', () => {
    expect(rows(draft()).map((row) => row.stage)).toEqual(['intake', 'spec', 'build', 'review', 'approve']);
    expect(rows(draft())[0]?.help).toMatch(/Decides whether and how much to build/);
  });

  it('puts a stage on Claude Code unless the draft says another, with its model and the one it starts with marked', () => {
    const [intake] = rows(draft());
    expect(intake?.provider).toBe('claude');
    expect(intake?.control).toEqual({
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
    expect(rows(draft())[3]?.control).toEqual({ kind: 'review', text: 'Each reviewer keeps its Claude model' });
  });

  it('lets a stage on Codex take any model, with suggestions and a placeholder for its own default', () => {
    const [intake] = rows(draft({ providers: { intake: 'codex' }, providerModels: { intake: 'gpt-5.5' } }));
    expect(intake?.control).toEqual({ kind: 'codex', value: 'gpt-5.5', placeholder: 'Codex default', suggestions: ['gpt-6-luna', 'gpt-5.5', 'gpt-6.2-sol'] });
    expect(rows(draft({ providers: { intake: 'codex' } }))[0]?.control).toMatchObject({ kind: 'codex', value: '' });
  });

  it('lets a stage on OpenCode pick a model from the list of OpenRouter', () => {
    const picked = rows(draft({ providers: { spec: 'opencode' }, providerModels: { spec: 'openrouter/acme/coder' } }))[1];
    expect(picked?.control).toEqual({ kind: 'opencode', value: 'openrouter/acme/coder', label: 'openrouter/acme/coder', current: 'acme/coder' });
    expect(rows(draft({ providers: { spec: 'opencode' } }))[1]?.control).toEqual({ kind: 'opencode', value: undefined, label: 'Choose a model...', current: null });
  });

  it('offers each provider with the reason it cannot be chosen', () => {
    const [intake, , build] = rows(draft(), settings({ providerConsents: undefined }));
    expect(intake?.choices).toEqual([
      { key: 'claude', label: 'Claude Code' },
      { key: 'codex', label: 'Codex', disabled: true, reason: 'Allow Codex for this project first, in the Providers section' },
      { key: 'opencode', label: 'OpenCode', disabled: true, reason: 'Allow OpenCode for this project first, in the Providers section' },
    ]);
    expect(build?.choices.map((choice) => choice.key)).toEqual(['claude', 'codex', 'opencode']);
  });

  it('says, where the builder is set to OpenCode, that a free model does not reach the end of a job', () => {
    expect(rows(draft({ providers: { build: 'opencode' } }))[2]?.note).toMatch(/A free model does not reach the end of a job/);
    expect(rows(draft({ providers: { spec: 'opencode' } }))[1]?.note).toBeUndefined();
    expect(rows(draft())[2]?.note).toBeUndefined();
  });

  it('offers no OpenCode until the project offers it', () => {
    expect(rows(draft(), settings({ opencodeOffered: false }))[0]?.choices.map((choice) => choice.key)).toEqual(['claude', 'codex']);
  });

  it('keeps selectable the provider a stage is already set to, whatever has changed since', () => {
    const [intake] = rows(draft({ providers: { intake: 'codex' } }), settings(), { ...status, codex: { available: false, version: null, auth: null, supported: false } });
    expect(intake?.choices[1]).toMatchObject({ key: 'codex', reason: 'Codex is not installed on this computer' });
    expect(intake?.choices[1]?.disabled).toBeUndefined();
  });
});

describe('what the controls change', () => {
  it('choosing a provider clears the model of the stage', () => {
    const d = draft({ providers: { build: 'codex' }, providerModels: { build: 'gpt-5.5' } });
    expect(chooseStageProvider(d, 'build', 'claude')).toEqual({ providers: {}, providerModels: {} });
    expect(chooseStageProvider(d, 'build', 'opencode')).toEqual({ providers: { build: 'opencode' }, providerModels: {} });
  });

  it('a Claude model is set on the four stages that have one', () => {
    expect(setStageAlias(draft(), 'spec', 'haiku')).toEqual({ models: { intake: 'opus', spec: 'haiku', build: 'sonnet', approve: 'opus' } });
  });

  it("the model of a stage on Codex is typed, and blank is Codex's own default", () => {
    expect(setCodexModel(draft(), 'build', 'gpt-5.5')).toEqual({ providerModels: { build: 'gpt-5.5' } });
    expect(setCodexModel(draft({ providerModels: { build: 'gpt-5.5' } }), 'build', '')).toEqual({ providerModels: {} });
  });

  it('the model of a stage on OpenCode is the one picked, with the prefix of OpenRouter', () => {
    expect(setOpenRouterModel(draft(), 'review', 'acme/coder')).toEqual({ providerModels: { review: 'openrouter/acme/coder' } });
  });
});
