// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import {
  CLAUDE_MODELS, OPENROUTER_PREFIX, STAGE_TEXT, chooseProvider, claudeOptionLabel, codexModel, openRouterId, openRouterModel, providerChoices, withStage,
} from '../../../../shared/src/factory-provider-choice';
import { settingsOf } from './panels.scenarios';
import { consentedSettings, statusOf } from './provider.scenarios';

const reasons = (stage: Parameters<typeof providerChoices>[0], settings = consentedSettings(), status: ReturnType<typeof statusOf> | 'unknown' = statusOf()) =>
  Object.fromEntries(providerChoices(stage, settings, status === 'unknown' ? undefined : status).map(choice => [choice.provider, choice.reason]));

describe('the providers a stage may be set to', () => {
  test('Claude Code is always offered, and so are Codex and OpenCode once they are here and the project agreed', () => {
    expect(reasons('spec')).toEqual({ claude: undefined, codex: undefined, opencode: undefined });
  });

  test('a provider the project did not agree to says where to agree', () => {
    const none = reasons('spec', settingsOf({ opencodeOffered: true }));
    expect(none.codex).toMatch(/Allow Codex for this project first/);
    expect(none.opencode).toMatch(/Allow OpenCode for this project first/);
  });

  test('OpenCode is not listed at all until the project offers it', () => {
    expect(Object.keys(reasons('spec', settingsOf()))).toEqual(['claude', 'codex']);
    expect(Object.keys(reasons('review', consentedSettings({ opencodeOffered: false })))).toEqual(['claude', 'codex']);
    expect(Object.keys(reasons('spec', settingsOf({ opencodeOffered: true })))).toEqual(['claude', 'codex', 'opencode']);
  });

  test('nothing but Claude Code is offered before the computer was read', () => {
    const unknown = reasons('spec', consentedSettings(), 'unknown');
    expect(unknown.codex).toMatch(/Not read/);
    expect(unknown.opencode).toMatch(/Not read/);
  });

  test('Codex needs to be installed and to support stages, and says what is missing', () => {
    const missing = statusOf({ codex: { available: false, version: null, auth: null, supported: false } });
    expect(reasons('spec', consentedSettings(), missing).codex).toMatch(/not installed/);
    const old = statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false, why: 'Needs Codex 0.9 or newer' } });
    expect(reasons('spec', consentedSettings(), old).codex).toBe('Needs Codex 0.9 or newer');
    const noWhy = statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false } });
    expect(reasons('spec', consentedSettings(), noWhy).codex).toMatch(/cannot run stages here/);
  });

  test('OpenCode needs to be installed', () => {
    expect(reasons('spec', consentedSettings(), statusOf({ opencode: { available: false, version: null } })).opencode).toMatch(/not installed/);
  });

  test('a consent for OpenCode given before it could build does not reach the builder: it is given again first', () => {
    const before = consentedSettings({ providerConsents: { codex: '2026-12-18T10:00:00.000Z', opencode: '2026-12-18T10:00:00.000Z' } });
    expect(reasons('build', before).opencode).toMatch(/before OpenCode could build: revoke it and allow it again/);
    expect(reasons('spec', before).opencode).toBeUndefined();
    expect(reasons('build', before).codex).toBeUndefined();
  });

  test('the build may be set to OpenCode, with a note on free models and the shell; no other stage has one', () => {
    expect(reasons('build')).toEqual({ claude: undefined, codex: undefined, opencode: undefined });
    const notes = (stage: Parameters<typeof providerChoices>[0], settings = consentedSettings()) => providerChoices(stage, settings, statusOf()).map(choice => choice.note);
    expect(notes('build')).toEqual([undefined, undefined, expect.stringMatching(/A free model does not reach the end of a job.*outside the worktree/)]);
    expect(notes('build', settingsOf({ opencodeOffered: true }))[2]).toBeDefined();
    expect(notes('spec')).toEqual([undefined, undefined, undefined]);
  });
});

describe('the model of a stage', () => {
  test('the Claude models are four, and the one a stage starts with says so', () => {
    expect(CLAUDE_MODELS).toEqual(['haiku', 'sonnet', 'opus', 'fable']);
    expect(claudeOptionLabel('opus', 'intake')).toBe('opus (default)');
    expect(claudeOptionLabel('haiku', 'intake')).toBe('haiku');
    expect(claudeOptionLabel('sonnet', 'build')).toBe('sonnet (default)');
  });

  test('has words for a reviewer, for Codex and for an empty OpenCode choice', () => {
    expect(STAGE_TEXT).toEqual({ reviewKeeps: 'Each reviewer keeps its Claude model', codexPlaceholder: 'Codex default', chooseModel: 'Choose a model...' });
  });

  test('an OpenRouter model is named with its prefix in the settings, and without it in the picker', () => {
    expect(OPENROUTER_PREFIX).toBe('openrouter/');
    expect(openRouterId('openrouter/acme/coder')).toBe('acme/coder');
    expect(openRouterId('gpt-6-luna')).toBeNull();
    expect(openRouterId(undefined)).toBeNull();
  });

  test('a stage is set or left out of a record', () => {
    expect(withStage({ build: 'a', spec: 'b' }, 'build', 'c')).toEqual({ spec: 'b', build: 'c' });
    expect(withStage({ build: 'a', spec: 'b' }, 'build', undefined)).toEqual({ spec: 'b' });
  });

  test('choosing a provider clears the model of the stage, and Claude Code is no choice at all', () => {
    const draft = { providers: { build: 'codex' as const, spec: 'codex' as const }, providerModels: { build: 'gpt-5.5', spec: 'gpt-6-luna' } };
    expect(chooseProvider(draft, 'build', 'opencode')).toEqual({ providers: { spec: 'codex', build: 'opencode' }, providerModels: { spec: 'gpt-6-luna' } });
    expect(chooseProvider(draft, 'build', 'claude')).toEqual({ providers: { spec: 'codex' }, providerModels: { spec: 'gpt-6-luna' } });
  });

  test('a Codex model is typed, and a blank is its own default', () => {
    expect(codexModel({ providers: {}, providerModels: {} }, 'build', 'gpt-5.5')).toEqual({ providerModels: { build: 'gpt-5.5' } });
    expect(codexModel({ providers: {}, providerModels: { build: 'gpt-5.5' } }, 'build', '  ')).toEqual({ providerModels: {} });
  });

  test('an OpenCode model is picked from the list', () => {
    expect(openRouterModel({ providers: {}, providerModels: {} }, 'review', 'acme/coder')).toEqual({ providerModels: { review: 'openrouter/acme/coder' } });
  });
});
