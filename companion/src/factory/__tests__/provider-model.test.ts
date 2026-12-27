// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import type { FactorySettings, ProviderStatus } from '@axiboard/shared/factory-types';
import { consentButton, keyAction, keyView, offerChange, providerConsentAction, providersView, revokeQuestion } from '../provider-model';

const status = (over: Partial<ProviderStatus> = {}): ProviderStatus => ({
  codex: { available: true, version: '0.9.1', auth: 'chatgpt', supported: true },
  opencode: { available: true, version: '1.2.3' },
  openrouterKey: false,
  ...over,
});
const settings = (over: Partial<FactorySettings> = {}): FactorySettings => ({ ...defaultFactorySettings(), ...over });
const at = '2026-12-18T10:00:00.000Z';

describe('providersView', () => {
  it('says what Codex is here, and its quota when it has one', () => {
    const view = providersView(settings(), status(), { codex: { sessionPercent: 30, weekPercent: 5, resetsAt: null, pausedBy: null } });
    expect(view.codex).toEqual({ line: 'Codex 0.9.1, logged in with a ChatGPT plan.', quota: 'Quota 5h 30% · week 5%' });
    expect(view.codexLabel).toBe('Codex');
    expect(view.codexHint).toMatch(/goes to OpenAI/);
  });

  it('says it was not read yet, and has no quota to say', () => {
    expect(providersView(settings(), undefined, undefined).codex).toEqual({ line: 'Not read from this computer yet.', quota: null });
  });

  it('shows OpenCode and the key only once the project offers it', () => {
    expect(providersView(settings(), status(), undefined).opencode).toBeNull();
    const view = providersView(settings({ opencodeOffered: true }), status({ openrouterKey: true, openrouterKeyUnreadable: true }), undefined);
    expect(view.opencode).toEqual({ line: 'OpenCode 1.2.3', quota: null });
    expect(view.keySaved).toBe(true);
    expect(view.keyUnreadable).toBe(true);
  });

  it('has no key saved while the computer was not read', () => {
    const view = providersView(settings({ opencodeOffered: true }), undefined, undefined);
    expect(view.keySaved).toBe(false);
    expect(view.keyUnreadable).toBe(false);
  });

  it('has the offer switch on only when the project offers OpenCode', () => {
    expect(providersView(settings(), status(), undefined).offered).toBe(false);
    expect(providersView(settings({ opencodeOffered: true }), status(), undefined).offered).toBe(true);
  });
});

describe('consentButton', () => {
  it('offers to allow a provider that is here, and not one that is not', () => {
    expect(consentButton('codex', settings(), status())).toEqual({ given: false, label: 'Allow Codex...', disabled: false });
    expect(consentButton('codex', settings(), status({ codex: { available: true, version: null, auth: null, supported: false } })).disabled).toBe(true);
    expect(consentButton('opencode', settings(), undefined)).toEqual({ given: false, label: 'Allow OpenCode...', disabled: true });
  });

  it('offers to revoke once the project agreed, whatever the computer has now', () => {
    expect(consentButton('codex', settings({ providerConsents: { codex: at } }), undefined)).toEqual({ given: true, label: 'Revoke Codex', disabled: false });
  });
});

describe('the consent requests', () => {
  it('gives or takes back the consent of a provider', () => {
    expect(providerConsentAction('codex', true)).toEqual({ op: 'provider-consent', provider: 'codex', on: true });
    expect(providerConsentAction('opencode', false)).toEqual({ op: 'provider-consent', provider: 'opencode', on: false });
  });

  it('asks before it takes one back, and says the stages go back to Claude Code', () => {
    expect(revokeQuestion('codex')).toBe("Stop sending this project's code to Codex? Its stages go back to Claude Code.");
  });
});

describe('offerChange', () => {
  it('turns the offer on with no question', () => {
    expect(offerChange(true, settings())).toEqual({ confirm: null, action: { op: 'opencode-offered', on: true } });
  });

  it('turns it off with no question while nothing uses OpenCode', () => {
    expect(offerChange(false, settings({ opencodeOffered: true }))).toEqual({ confirm: null, action: { op: 'opencode-offered', on: false } });
  });

  it('asks before it turns it off while a stage runs on OpenCode or the project agreed to it', () => {
    expect(offerChange(false, settings({ opencodeOffered: true, providers: { review: 'opencode' } })).confirm).toMatch(/Stop offering OpenCode in this project\?/);
    expect(offerChange(false, settings({ opencodeOffered: true, providerConsents: { opencode: at } })).confirm).toMatch(/Its stages go back to Claude Code/);
  });
});

describe('the OpenRouter key', () => {
  it('has a placeholder for a new key, and one for a key that is saved', () => {
    expect(keyView({ saved: false, unreadable: false, done: null, saving: false })).toEqual({
      has: false,
      placeholder: 'sk-or-...',
      saveLabel: 'Save key',
      status: null,
      waiting: null,
    });
    expect(keyView({ saved: true, unreadable: false, done: null, saving: false }).placeholder).toBe('Replace the saved key');
  });

  it('says it is saved, and that the computer cannot read a key it kept until it is saved again', () => {
    expect(keyView({ saved: true, unreadable: false, done: null, saving: false }).status).toBe('Saved');
    expect(keyView({ saved: true, unreadable: true, done: null, saving: false }).status).toBe('Saved, but this computer cannot read it: save it again');
    expect(keyView({ saved: true, unreadable: true, done: true, saving: false }).status).toBe('Saved');
  });

  it('follows what the form did until the state it caused arrives', () => {
    expect(keyView({ saved: false, unreadable: false, done: true, saving: false }).has).toBe(true);
    expect(keyView({ saved: true, unreadable: false, done: false, saving: false })).toMatchObject({ has: false, status: null });
  });

  it('says the keychain may ask for permission while the key is being saved', () => {
    const view = keyView({ saved: false, unreadable: false, done: null, saving: true });
    expect(view.saveLabel).toBe('Saving...');
    expect(view.status).toBeNull();
    expect(view.waiting).toMatch(/may ask for your permission/);
  });

  it('sends the key trimmed, or forgets it', () => {
    expect(keyAction('  sk-or-abc  ')).toEqual({ op: 'provider-key', provider: 'openrouter', key: 'sk-or-abc' });
    expect(keyAction(null)).toEqual({ op: 'provider-key', provider: 'openrouter', key: null });
  });
});
