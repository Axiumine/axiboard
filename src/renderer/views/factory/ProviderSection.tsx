// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The providers other than Claude Code: what this computer has of each, whether the project agreed to send its code there,
// and the OpenRouter key.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { FactorySettings, FactoryState, ProviderStatus, QuotaView } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { Field } from './Field';
import { showProviderConsentDialog } from './ProviderConsentDialog';
import { KEY_TEXT, OFFER_OPENCODE, PROVIDER_CONSENT, PROVIDER_FIELDS, canAllow, codexLine, keyPlaceholder, opencodeLine, providerQuotaLine, savedText, usesOpenCode } from '../../../../shared/src/factory-provider-text';
import type { ConsentProvider } from '../../../../shared/src/factory-provider-text';
import { useFactoryRequest } from './use-request';
import type { FactoryRequest } from './use-request';

interface SectionProps {
  projectId: string;
  projectName: string;
  settings: FactorySettings;
  providers: ProviderStatus | undefined;
  /** What the quota of Codex and OpenCode reads (state.providerQuota): shown beside the provider it is of. */
  // eslint-disable-next-line sonarjs/no-redundant-optional -- exactOptionalPropertyTypes: the tab passes state.providerQuota, which may be undefined
  quota?: FactoryState['providerQuota'] | undefined;
}

/** The button that gives a provider's consent or takes it back (after asking). */
function ConsentButton({ provider, request, ...rest }: Readonly<SectionProps & { provider: ConsentProvider; request: FactoryRequest }>): ReactElement {
  const text = PROVIDER_CONSENT[provider];
  const { projectId, projectName, settings, providers } = rest;
  const revoke = (): void => {
    if (confirmOnTarget(text.revokeQuestion)) void request.run(() => factoryApi().factoryAction(projectId, { op: 'provider-consent', provider, on: false }));
  };
  if (settings.providerConsents?.[provider])
    return (
      <button type="button" className="fx-btn" disabled={request.busy} onClick={revoke}>
        {text.revoke}
      </button>
    );
  return (
    <button type="button" className="fx-btn" disabled={!canAllow(provider, providers)} onClick={() => showProviderConsentDialog({ projectId, projectName, provider })}>
      {text.allow}
    </button>
  );
}

/** What the last request answered when it was refused, until the next request is on its way: an old refusal never sits beside a new wait. */
function Refusal({ request }: Readonly<{ request: Pick<FactoryRequest, 'error' | 'busy'> }>): ReactElement | null {
  if (request.error === null || request.busy) return null;
  return (
    <div className="fx-error" role="alert">
      {request.error}
    </div>
  );
}

interface KeyForm {
  key: string;
  setKey: (key: string) => void;
  /** What this form did, until the state it caused arrives: true after Save, false after Forget. */
  done: boolean | null;
  /** The save that has no answer yet: the keychain of the computer may be asking the user for permission. */
  saving: boolean;
  error: string | null;
  busy: boolean;
  send: (value: string | null) => Promise<void>;
}

/** What is typed in the field of the key, and the request that saves or forgets it. */
function useKeyForm(projectId: string, saved: boolean): KeyForm {
  const [key, setKey] = useState('');
  const [done, setDone] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const { error, busy, run } = useFactoryRequest();
  // The state the request caused has arrived: it speaks for the key again.
  useEffect(() => setDone(null), [saved]);
  const send = async (value: string | null): Promise<void> => {
    setSaving(value !== null);
    const ok = await run(() => factoryApi().factoryAction(projectId, { op: 'provider-key', provider: 'openrouter', key: value }));
    setSaving(false);
    if (ok) {
      setKey('');
      setDone(value !== null);
    }
  };
  return { key, setKey, done, saving, error, busy, send };
}

/** The OpenRouter key: typed once, kept encrypted by the app, and never shown again. */
function OpenRouterKey({ projectId, saved, unreadable }: Readonly<{ projectId: string; saved: boolean; unreadable: boolean }>): ReactElement {
  const { key, setKey, done, saving, error, busy, send } = useKeyForm(projectId, saved);
  const has = done ?? saved;
  return (
    <Field label={KEY_TEXT.label} hint={KEY_TEXT.hint}>
      <input className="settings-input fx-key" type="password" aria-label={KEY_TEXT.label} autoComplete="off" placeholder={keyPlaceholder(has)} readOnly={saving} value={key} onChange={(event) => setKey(event.target.value)} />
      <button
        type="button"
        className="fx-btn"
        disabled={busy || key.trim() === ''}
        onClick={() => {
          void send(key.trim());
        }}
      >
        {saving ? KEY_TEXT.saving : KEY_TEXT.save}
      </button>
      {has ? (
        <button
          type="button"
          className="fx-btn"
          disabled={busy}
          onClick={() => {
            void send(null);
          }}
        >
          {KEY_TEXT.forget}
        </button>
      ) : null}
      {has && !saving ? (
        <span className="fx-saved" role="status">
          {savedText(done, unreadable)}
        </span>
      ) : null}
      {saving ? (
        <div className="fx-hint" role="status">
          {KEY_TEXT.waiting}
        </div>
      ) : null}
      <Refusal request={{ error, busy }} />
    </Field>
  );
}

/** The quota line of a provider, when it has one. */
function QuotaLine({ view }: Readonly<{ view: QuotaView | undefined }>): ReactElement | null {
  const line = providerQuotaLine(view);
  return line === null ? null : <span className="fx-provider-line fx-provider-quota">{line}</span>;
}

/** The one switch of OpenCode: off by default, and while it is off nothing else of OpenCode shows. */
function OfferSwitch({ projectId, settings, request }: Readonly<{ projectId: string; settings: FactorySettings; request: FactoryRequest }>): ReactElement {
  const change = (on: boolean): void => {
    if (!on && usesOpenCode(settings) && !confirmOnTarget(OFFER_OPENCODE.offQuestion)) return;
    void request.run(() => factoryApi().factoryAction(projectId, { op: 'opencode-offered', on }));
  };
  return (
    <Field label={PROVIDER_FIELDS.offer} hint={OFFER_OPENCODE.hint}>
      <label className="fx-check-field">
        <input type="checkbox" checked={settings.opencodeOffered === true} disabled={request.busy} onChange={(event) => change(event.target.checked)} />
        <span>{OFFER_OPENCODE.label}</span>
      </label>
    </Field>
  );
}

/** What OpenCode adds to the section once the project offers it: its program, its consent and the OpenRouter key. */
function OpenCodeFields(props: Readonly<SectionProps & { request: FactoryRequest }>): ReactElement {
  return (
    <>
      <Field label={PROVIDER_FIELDS.opencode.label} hint={PROVIDER_FIELDS.opencode.hint}>
        <span className="fx-provider-line">{opencodeLine(props.providers)}</span>
        <QuotaLine view={props.quota?.opencode} />
        <ConsentButton {...props} provider="opencode" />
      </Field>
      <OpenRouterKey projectId={props.projectId} saved={props.providers?.openrouterKey === true} unreadable={props.providers?.openrouterKeyUnreadable === true} />
    </>
  );
}

export function ProviderSection(props: Readonly<SectionProps>): ReactElement {
  const request = useFactoryRequest();
  return (
    <section className="fx-providers" aria-label={PROVIDER_FIELDS.title}>
      <div className="fx-providers-title">{PROVIDER_FIELDS.title}</div>
      <Field label={PROVIDER_FIELDS.codex.label} hint={PROVIDER_FIELDS.codex.hint}>
        <span className="fx-provider-line">{codexLine(props.providers)}</span>
        <QuotaLine view={props.quota?.codex} />
        <ConsentButton {...props} provider="codex" request={request} />
      </Field>
      <OfferSwitch projectId={props.projectId} settings={props.settings} request={request} />
      {props.settings.opencodeOffered === true ? <OpenCodeFields {...props} request={request} /> : null}
      <Refusal request={request} />
    </section>
  );
}
