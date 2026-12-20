// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { providerChoices } from '../../../../shared/src/factory-provider-choice';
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

  test('the build never offers OpenCode, however ready it is', () => {
    expect(reasons('build').opencode).toBe('The OpenCode builder is not ready yet');
    expect(reasons('build').codex).toBeUndefined();
  });
});
