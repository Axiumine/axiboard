// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { KEY_TEXT, OFFER_OPENCODE, PROVIDER_CONSENT, PROVIDER_FIELDS, canAllow, codexLine, keyPlaceholder, opencodeLine, providerQuotaLine, savedText, usesOpenCode, type ConsentProvider } from './factory-provider-text';
import type { FactorySettings, ProviderStatus } from './factory-types';
import type { FactoryRemoteAction, FactoryStateDto } from './remote/dto-factory';

// The providers other than Claude Code, in the Settings of the Factory tab (the desktop's ProviderSection): what this computer has
// of each, whether the project agreed to send its code there, the offer of OpenCode and the OpenRouter key. The key is typed in a
// field and sent once: it is not kept here, and the computer never sends it back (only whether one is saved).

type ProviderLine = { line: string; quota: string | null };

type ProvidersView = {
  codexLabel: string;
  codexHint: string;
  codex: ProviderLine;
  /** OpenCode's line, null until the project offers it. */
  opencode: ProviderLine | null;
  opencodeLabel: string;
  opencodeHint: string;
  offered: boolean;
  keySaved: boolean;
  keyUnreadable: boolean;
};

/** What the section says of each provider, with the quota the computer reads of it. */
function providersView(settings: FactorySettings, status: ProviderStatus | undefined, quota: FactoryStateDto['providerQuota']): ProvidersView {
  const offered = settings.opencodeOffered === true;
  return {
    codexLabel: PROVIDER_FIELDS.codex.label,
    codexHint: PROVIDER_FIELDS.codex.hint,
    codex: { line: codexLine(status), quota: providerQuotaLine(quota?.codex) },
    opencodeLabel: PROVIDER_FIELDS.opencode.label,
    opencodeHint: PROVIDER_FIELDS.opencode.hint,
    opencode: offered ? { line: opencodeLine(status), quota: providerQuotaLine(quota?.opencode) } : null,
    offered,
    keySaved: status?.openrouterKey === true,
    keyUnreadable: status?.openrouterKeyUnreadable === true,
  };
}

type ConsentButtonView = { given: boolean; label: string; disabled: boolean };

/** The button that gives a provider's consent, or takes it back (that one is always possible). */
function consentButton(provider: ConsentProvider, settings: FactorySettings, status: ProviderStatus | undefined): ConsentButtonView {
  const text = PROVIDER_CONSENT[provider];
  if (settings.providerConsents?.[provider]) return { given: true, label: text.revoke, disabled: false };
  return { given: false, label: text.allow, disabled: !canAllow(provider, status) };
}

/** The project's consent that its code goes to Codex or OpenCode, given or taken back. */
const providerConsentAction = (provider: ConsentProvider, on: boolean): FactoryRemoteAction => ({ op: 'provider-consent', provider, on });

/** What the computer asks before a provider's consent is taken back. */
const revokeQuestion = (provider: ConsentProvider): string => PROVIDER_CONSENT[provider].revokeQuestion;

/** The switch that offers OpenCode: turning it off asks first when the project uses OpenCode, and then takes its consent back. */
function offerChange(on: boolean, settings: FactorySettings): { confirm: string | null; action: FactoryRemoteAction } {
  return { confirm: !on && usesOpenCode(settings) ? OFFER_OPENCODE.offQuestion : null, action: { op: 'opencode-offered', on } };
}

type KeyFacts = {
  /** The computer holds a key. */
  saved: boolean;
  /** The computer holds one it cannot read. */
  unreadable: boolean;
  /** What this form did, until the state it caused arrives: true after Save, false after Forget, null before. */
  done: boolean | null;
  /** A save is on its way: the keychain of the computer may be asking for permission. */
  saving: boolean;
};

type KeyView = { has: boolean; placeholder: string; saveLabel: string; status: string | null; waiting: string | null };

/** What the key field says: whether a key is saved, and the note while it is being saved. */
function keyView({ saved, unreadable, done, saving }: KeyFacts): KeyView {
  const has = done ?? saved;
  return {
    has,
    placeholder: keyPlaceholder(has),
    saveLabel: saving ? KEY_TEXT.saving : KEY_TEXT.save,
    status: has && !saving ? savedText(done, unreadable) : null,
    waiting: saving ? KEY_TEXT.waiting : null,
  };
}

/** The key as the computer takes it: typed text, trimmed, or null to forget the one it holds. */
const keyAction = (key: string | null): FactoryRemoteAction => ({ op: 'provider-key', provider: 'openrouter', key: key === null ? null : key.trim() });

export type { ProviderLine, ProvidersView, ConsentButtonView, KeyFacts, KeyView };
export { providersView, consentButton, providerConsentAction, revokeQuestion, offerChange, keyView, keyAction };
