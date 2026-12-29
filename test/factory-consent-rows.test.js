// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-consent-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { consentAction, consentReady, consentRows, revokeAction } = require(paths.file('shared/src/factory-consent-rows'));

const at = '2026-12-18T10:00:00.000Z';
describe('consentRows', () => {
  it('offers to give the typed consents, and nothing for the autopilot one that is not given', () => {
    assert.deepStrictEqual(consentRows(defaultFactorySettings()), [
      { what: 'merge', action: 'allow', label: 'Allow merging alone...' },
      { what: 'unprotected', action: 'allow', label: 'Work without branch protection...' },
    ]);
  });
  it('offers to take back each one that was given', () => {
    const settings = { ...defaultFactorySettings(), mergeConsentAt: at, unprotectedConsentAt: at, autopilotConsentAt: at };
    assert.deepStrictEqual(consentRows(settings), [
      { what: 'merge', action: 'revoke', label: 'Revoke merging alone' },
      { what: 'unprotected', action: 'revoke', label: 'Revoke working without branch protection' },
      { what: 'autopilot', action: 'revoke', label: 'Revoke the autopilot consent' },
    ]);
  });
});
describe('consentAction', () => {
  it('sends the project name only for the two consents that ask for it', () => {
    assert.deepStrictEqual(consentAction('enable', 'Demo'), { op: 'consent', what: 'enable' });
    assert.deepStrictEqual(consentAction('autopilot', 'Demo'), { op: 'consent', what: 'autopilot' });
    assert.deepStrictEqual(consentAction('merge', 'Demo'), { op: 'consent', what: 'merge', typed: 'Demo' });
    assert.deepStrictEqual(consentAction('unprotected', 'Demo'), { op: 'consent', what: 'unprotected', typed: 'Demo' });
  });
});
describe('consentReady', () => {
  it('waits for the exact name where one is typed, and while a request is on its way', () => {
    assert.strictEqual(consentReady('enable', '', 'Demo', false), true);
    assert.strictEqual(consentReady('merge', 'Demo', 'Demo', false), true);
    assert.strictEqual(consentReady('merge', 'demo', 'Demo', false), false);
    assert.strictEqual(consentReady('unprotected', '', 'Demo', false), false);
    assert.strictEqual(consentReady('enable', '', 'Demo', true), false);
  });
});
describe('revokeAction', () => {
  it('takes a consent back, and turning the factory off is taking the enable one back', () => {
    assert.deepStrictEqual(revokeAction('merge'), { op: 'revoke', what: 'merge' });
    assert.deepStrictEqual(revokeAction('enable'), { op: 'revoke', what: 'enable' });
  });
});
