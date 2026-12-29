// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { CONSENT_ROW_TEXT, CONSENT_TEXT, type ConsentWhat } from './factory-consent-text';
import type { FactorySettings } from './factory-types';
import type { FactoryRemoteAction } from './remote/dto-factory';

// The consents of a project's factory: enabling it, working alone, merging alone and working without branch protection (the
// desktop's ConsentDialog and the consent buttons of its settings). The engine alone writes them; the two that weaken a safeguard
// ask for the project's name, which it checks again.

/** When the user agreed to each consent that has a button in the settings. */
const GIVEN: Readonly<Record<'merge' | 'unprotected' | 'autopilot', (settings: FactorySettings) => string | undefined>> = {
  merge: (settings) => settings.mergeConsentAt,
  unprotected: (settings) => settings.unprotectedConsentAt,
  autopilot: (settings) => settings.autopilotConsentAt,
};

type ConsentRowView = { what: 'merge' | 'unprotected' | 'autopilot'; action: 'allow' | 'revoke'; label: string };

/** The consent buttons of the settings: take back the one that was given, ask for the one that was not (the autopilot's is the level). */
function consentRows(settings: FactorySettings): ConsentRowView[] {
  return CONSENT_ROW_TEXT.flatMap(({ what, allow, revoke }): ConsentRowView[] => {
    if (GIVEN[what](settings)) return [{ what, action: 'revoke', label: revoke }];
    return allow === null ? [] : [{ what, action: 'allow', label: allow }];
  });
}

/** The request that gives a consent: the project's name is sent where the consent asks for it. */
function consentAction(what: ConsentWhat, typed: string): FactoryRemoteAction {
  return CONSENT_TEXT[what].typed ? { op: 'consent', what, typed } : { op: 'consent', what };
}

/** Whether the agree button can be pressed: no request is on its way and, where the project's name is typed, it is exactly that. */
function consentReady(what: ConsentWhat, typed: string, projectName: string, busy: boolean): boolean {
  return !busy && (!CONSENT_TEXT[what].typed || typed === projectName);
}

/** The request that takes a consent back; turning the factory off is taking back the first one. */
const revokeAction = (what: ConsentWhat): FactoryRemoteAction => ({ op: 'revoke', what });

export type { ConsentRowView };
export { consentRows, consentAction, consentReady, revokeAction };
