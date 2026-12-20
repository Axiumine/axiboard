// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import { consentAction, consentReady, consentRows, revokeAction } from '../settings-consent-model';

const at = '2026-12-18T10:00:00.000Z';

describe('consentRows', () => {
  it('offers to give the typed consents, and nothing for the autopilot one that is not given', () => {
    expect(consentRows(defaultFactorySettings())).toEqual([
      { what: 'merge', action: 'allow', label: 'Allow merging alone...' },
      { what: 'unprotected', action: 'allow', label: 'Work without branch protection...' },
    ]);
  });

  it('offers to take back each one that was given', () => {
    const settings = { ...defaultFactorySettings(), mergeConsentAt: at, unprotectedConsentAt: at, autopilotConsentAt: at };
    expect(consentRows(settings)).toEqual([
      { what: 'merge', action: 'revoke', label: 'Revoke merging alone' },
      { what: 'unprotected', action: 'revoke', label: 'Revoke working without branch protection' },
      { what: 'autopilot', action: 'revoke', label: 'Revoke the autopilot consent' },
    ]);
  });
});

describe('consentAction', () => {
  it('sends the project name only for the two consents that ask for it', () => {
    expect(consentAction('enable', 'Demo')).toEqual({ op: 'consent', what: 'enable' });
    expect(consentAction('autopilot', 'Demo')).toEqual({ op: 'consent', what: 'autopilot' });
    expect(consentAction('merge', 'Demo')).toEqual({ op: 'consent', what: 'merge', typed: 'Demo' });
    expect(consentAction('unprotected', 'Demo')).toEqual({ op: 'consent', what: 'unprotected', typed: 'Demo' });
  });
});

describe('consentReady', () => {
  it('waits for the exact name where one is typed, and while a request is on its way', () => {
    expect(consentReady('enable', '', 'Demo', false)).toBe(true);
    expect(consentReady('merge', 'Demo', 'Demo', false)).toBe(true);
    expect(consentReady('merge', 'demo', 'Demo', false)).toBe(false);
    expect(consentReady('unprotected', '', 'Demo', false)).toBe(false);
    expect(consentReady('enable', '', 'Demo', true)).toBe(false);
  });
});

describe('revokeAction', () => {
  it('takes a consent back, and turning the factory off is taking the enable one back', () => {
    expect(revokeAction('merge')).toEqual({ op: 'revoke', what: 'merge' });
    expect(revokeAction('enable')).toEqual({ op: 'revoke', what: 'enable' });
  });
});
