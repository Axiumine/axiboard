// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-providers-view.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { consentButton, keyAction, keyView, offerChange, providerConsentAction, providersView, revokeQuestion } = require(paths.file('shared/src/factory-providers-view'));

const status = (over = {}) => ({
  codex: { available: true, version: '0.9.1', auth: 'chatgpt', supported: true },
  opencode: { available: true, version: '1.2.3' },
  openrouterKey: false,
  ...over,
});
const settings = (over = {}) => ({ ...defaultFactorySettings(), ...over });
const at = '2026-12-18T10:00:00.000Z';
describe('providersView', () => {
  it('says what Codex is here, and its quota when it has one', () => {
    const view = providersView(settings(), status(), { codex: { sessionPercent: 30, weekPercent: 5, resetsAt: null, pausedBy: null } });
    assert.deepStrictEqual(view.codex, { line: 'Codex 0.9.1, logged in with a ChatGPT plan.', quota: 'Quota 5h 30% · week 5%' });
    assert.strictEqual(view.codexLabel, 'Codex');
    assert.match(view.codexHint, /goes to OpenAI/);
  });
  it('says it was not read yet, and has no quota to say', () => {
    assert.deepStrictEqual(providersView(settings(), undefined, undefined).codex, { line: 'Not read from this computer yet.', quota: null });
  });
  it('shows OpenCode and the key only once the project offers it', () => {
    assert.strictEqual(providersView(settings(), status(), undefined).opencode, null);
    const view = providersView(settings({ opencodeOffered: true }), status({ openrouterKey: true, openrouterKeyUnreadable: true }), undefined);
    assert.deepStrictEqual(view.opencode, { line: 'OpenCode 1.2.3', quota: null });
    assert.strictEqual(view.keySaved, true);
    assert.strictEqual(view.keyUnreadable, true);
  });
  it('has no key saved while the computer was not read', () => {
    const view = providersView(settings({ opencodeOffered: true }), undefined, undefined);
    assert.strictEqual(view.keySaved, false);
    assert.strictEqual(view.keyUnreadable, false);
  });
  it('has the offer switch on only when the project offers OpenCode', () => {
    assert.strictEqual(providersView(settings(), status(), undefined).offered, false);
    assert.strictEqual(providersView(settings({ opencodeOffered: true }), status(), undefined).offered, true);
  });
});
describe('consentButton', () => {
  it('offers to allow a provider that is here, and not one that is not', () => {
    assert.deepStrictEqual(consentButton('codex', settings(), status()), { given: false, label: 'Allow Codex...', disabled: false });
    assert.strictEqual(consentButton('codex', settings(), status({ codex: { available: true, version: null, auth: null, supported: false } })).disabled, true);
    assert.deepStrictEqual(consentButton('opencode', settings(), undefined), { given: false, label: 'Allow OpenCode...', disabled: true });
  });
  it('offers to revoke once the project agreed, whatever the computer has now', () => {
    assert.deepStrictEqual(consentButton('codex', settings({ providerConsents: { codex: at } }), undefined), { given: true, label: 'Revoke Codex', disabled: false });
  });
});
describe('the consent requests', () => {
  it('gives or takes back the consent of a provider', () => {
    assert.deepStrictEqual(providerConsentAction('codex', true), { op: 'provider-consent', provider: 'codex', on: true });
    assert.deepStrictEqual(providerConsentAction('opencode', false), { op: 'provider-consent', provider: 'opencode', on: false });
  });
  it('asks before it takes one back, and says the stages go back to Claude Code', () => {
    assert.strictEqual(revokeQuestion('codex'), "Stop sending this project's code to Codex? Its stages go back to Claude Code.");
  });
});
describe('offerChange', () => {
  it('turns the offer on with no question', () => {
    assert.deepStrictEqual(offerChange(true, settings()), { confirm: null, action: { op: 'opencode-offered', on: true } });
  });
  it('turns it off with no question while nothing uses OpenCode', () => {
    assert.deepStrictEqual(offerChange(false, settings({ opencodeOffered: true })), { confirm: null, action: { op: 'opencode-offered', on: false } });
  });
  it('asks before it turns it off while a stage runs on OpenCode or the project agreed to it', () => {
    assert.match(offerChange(false, settings({ opencodeOffered: true, providers: { review: 'opencode' } })).confirm, /Stop offering OpenCode in this project\?/);
    assert.match(offerChange(false, settings({ opencodeOffered: true, providerConsents: { opencode: at } })).confirm, /Its stages go back to Claude Code/);
  });
});
describe('the OpenRouter key', () => {
  it('has a placeholder for a new key, and one for a key that is saved', () => {
    assert.deepStrictEqual(keyView({ saved: false, unreadable: false, done: null, saving: false }), {
      has: false,
      placeholder: 'sk-or-...',
      saveLabel: 'Save key',
      status: null,
      waiting: null,
    });
    assert.strictEqual(keyView({ saved: true, unreadable: false, done: null, saving: false }).placeholder, 'Replace the saved key');
  });
  it('says it is saved, and that the computer cannot read a key it kept until it is saved again', () => {
    assert.strictEqual(keyView({ saved: true, unreadable: false, done: null, saving: false }).status, 'Saved');
    assert.strictEqual(keyView({ saved: true, unreadable: true, done: null, saving: false }).status, 'Saved, but this computer cannot read it: save it again');
    assert.strictEqual(keyView({ saved: true, unreadable: true, done: true, saving: false }).status, 'Saved');
  });
  it('follows what the form did until the state it caused arrives', () => {
    assert.strictEqual(keyView({ saved: false, unreadable: false, done: true, saving: false }).has, true);
    assert.partialDeepStrictEqual(keyView({ saved: true, unreadable: false, done: false, saving: false }), { has: false, status: null });
  });
  it('says the keychain may ask for permission while the key is being saved', () => {
    const view = keyView({ saved: false, unreadable: false, done: null, saving: true });
    assert.strictEqual(view.saveLabel, 'Saving...');
    assert.strictEqual(view.status, null);
    assert.match(view.waiting, /may ask for your permission/);
  });
  it('sends the key trimmed, or forgets it', () => {
    assert.deepStrictEqual(keyAction('  sk-or-abc  '), { op: 'provider-key', provider: 'openrouter', key: 'sk-or-abc' });
    assert.deepStrictEqual(keyAction(null), { op: 'provider-key', provider: 'openrouter', key: null });
  });
});

describe('the quota of OpenCode', () => {
  it('is said beside its version once the computer reads one', () => {
    const quota = { opencode: { sessionPercent: null, weekPercent: 40, resetsAt: null, pausedBy: null } };
    const view = providersView(settings({ opencodeOffered: true }), status(), quota);
    assert.deepStrictEqual(view.opencode, { line: 'OpenCode 1.2.3', quota: 'Quota 5h ? · week 40%' });
  });
});
