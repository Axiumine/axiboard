// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { KEY_TEXT, PROVIDER_CONSENT, PROVIDER_FIELDS, canAllow, codexLine, keyPlaceholder, opencodeLine, providerQuotaLine, savedText, usesOpenCode } from '../../../../shared/src/factory-provider-text';
import { statusOf } from './provider.scenarios';

describe('what the user agrees to', () => {
  test('Codex: the code goes to OpenAI, and taking it back sends the stages to Claude Code', () => {
    const text = PROVIDER_CONSENT.codex;
    expect(text.points.join(' ')).toMatch(/to OpenAI/);
    expect(text.points.join(' ')).toMatch(/billed per token/);
    expect(text.revokeQuestion).toMatch(/go back to Claude Code/);
  });

  test('OpenCode: the code goes to the provider of each model, and free models have no data guarantee', () => {
    const text = PROVIDER_CONSENT.opencode;
    expect(text.points.join(' ')).toMatch(/provider of each model/);
    expect(text.points.join(' ')).toMatch(/data policy is not guaranteed.*about 50 free requests a day/);
    expect(text.allow).toBe('Allow OpenCode...');
    expect(text.revokeQuestion).toMatch(/go back to Claude Code/);
  });
});

describe('what Codex is here', () => {
  test('is not known before the computer was read, nor when it is not installed', () => {
    expect(codexLine(undefined)).toMatch(/Not read/);
    expect(codexLine(statusOf({ codex: { available: false, version: null, auth: null, supported: false } }))).toBe('Not installed on this computer.');
  });

  test('says how it is logged in: a plan, or a key that is billed per token', () => {
    expect(codexLine(statusOf())).toBe('Codex 0.9.1, logged in with a ChatGPT plan.');
    expect(codexLine(statusOf({ codex: { available: true, version: '0.9.1', auth: 'apikey', supported: true } }))).toBe(
      'Codex 0.9.1, logged in with an API key: billed per token, quota not measured.',
    );
    expect(codexLine(statusOf({ codex: { available: true, version: null, auth: null, supported: true } }))).toBe('Codex, not logged in.');
  });

  test('says why it cannot run stages here', () => {
    expect(codexLine(statusOf({ codex: { available: true, version: '0.1.0', auth: null, supported: false, why: 'Needs a newer Codex' } }))).toBe('Codex 0.1.0: Needs a newer Codex');
    expect(codexLine(statusOf({ codex: { available: true, version: null, auth: null, supported: false } }))).toBe('Codex: it cannot run stages here.');
  });
});

describe('what OpenCode is here', () => {
  test('is not known, not installed, or installed with or without its version', () => {
    expect(opencodeLine(undefined)).toMatch(/Not read/);
    expect(opencodeLine(statusOf({ opencode: { available: false, version: null } }))).toBe('Not installed on this computer.');
    expect(opencodeLine(statusOf())).toBe('OpenCode 1.2.3');
    expect(opencodeLine(statusOf({ opencode: { available: true, version: null } }))).toBe('OpenCode is installed.');
  });
});

describe('the quota of a provider', () => {
  const view = { sessionPercent: 30, weekPercent: 4.6, resetsAt: null, pausedBy: null } as const;

  test('is the window the provider reads, with a mark for the half it does not', () => {
    expect(providerQuotaLine(view)).toBe('Quota 5h 30% · week 5%');
    expect(providerQuotaLine({ ...view, sessionPercent: null })).toBe('Quota 5h ? · week 5%');
  });

  test('is nothing when there is no reading or no window', () => {
    expect(providerQuotaLine(undefined)).toBeNull();
    expect(providerQuotaLine({ ...view, sessionPercent: null, weekPercent: null })).toBeNull();
  });

  test('says when the provider is paused for its quota, and until when it is known', () => {
    expect(providerQuotaLine({ ...view, pausedBy: 'quota' })).toBe('Paused: quota used up.');
    expect(providerQuotaLine({ ...view, pausedBy: 'quota', resetsAt: '2026-12-19T00:00:00.000Z' })).toMatch(/^Paused: quota used up until .+\.$/);
  });
});

describe('the providers section', () => {
  test('names the section and each provider, and what it is for', () => {
    expect(PROVIDER_FIELDS.title).toBe('Providers');
    expect(PROVIDER_FIELDS.codex.hint).toMatch(/goes to OpenAI/);
    expect(PROVIDER_FIELDS.opencode.hint).toMatch(/provider of the model/);
    expect(PROVIDER_FIELDS.offer).toBe('Experimental');
  });

  test('the key field says what it keeps, and that a saved key is replaced, not shown', () => {
    expect(KEY_TEXT.label).toBe('OpenRouter key');
    expect(KEY_TEXT.hint).toMatch(/never shown again/);
    expect(keyPlaceholder(false)).toBe('sk-or-...');
    expect(keyPlaceholder(true)).toBe('Replace the saved key');
    expect([KEY_TEXT.save, KEY_TEXT.saving, KEY_TEXT.forget]).toEqual(['Save key', 'Saving...', 'Forget key']);
    expect(KEY_TEXT.waiting).toMatch(/may ask for your permission/);
  });

  test('says the key is saved, and that the computer cannot read one it kept until the form saves it again', () => {
    expect(savedText(null, false)).toBe('Saved');
    expect(savedText(true, true)).toBe('Saved');
    expect(savedText(null, true)).toMatch(/cannot read it: save it again/);
  });

  test('a provider can be allowed when it is here and can run stages', () => {
    expect(canAllow('codex', undefined)).toBe(false);
    expect(canAllow('codex', statusOf({ codex: { available: true, version: '1', auth: null, supported: true } }))).toBe(true);
    expect(canAllow('codex', statusOf({ codex: { available: true, version: '1', auth: null, supported: false } }))).toBe(false);
    expect(canAllow('opencode', statusOf({ opencode: { available: true, version: null } }))).toBe(true);
    expect(canAllow('opencode', statusOf({ opencode: { available: false, version: null } }))).toBe(false);
  });

  test('OpenCode is in use when a stage runs on it or the project holds its consent', () => {
    expect(usesOpenCode({})).toBe(false);
    expect(usesOpenCode({ providers: { build: 'codex' } })).toBe(false);
    expect(usesOpenCode({ providers: { review: 'opencode' } })).toBe(true);
    expect(usesOpenCode({ providerConsents: { opencode: '2026-12-18T10:00:00.000Z' } })).toBe(true);
  });
});
