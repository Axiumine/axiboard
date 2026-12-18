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
import { PROVIDER_CONSENT, codexLine, opencodeLine, providerQuotaLine } from './provider-text';
import type { ConsentProvider } from './provider-text';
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

/** Whether the provider can be allowed at all: it is on this computer and can run stages. */
function usable(provider: ConsentProvider, status: ProviderStatus | undefined): boolean {
  if (status === undefined) return false;
  return provider === 'codex' ? status.codex.supported : status.opencode.available;
}

/** The button that gives a provider's consent or takes it back (after asking). */
function ConsentButton({ provider, request, ...rest }: Readonly<SectionProps & { provider: ConsentProvider; request: FactoryRequest }>): ReactElement {
  const text = PROVIDER_CONSENT[provider];
  const { projectId, projectName, settings, providers } = rest;
  const revoke = (): void => {
    if (confirmOnTarget(text.revokeQuestion)) void request.run(() => factoryApi().factoryAction(projectId, { op: 'provider-consent', provider, on: false }));
  };
  if (settings.providerConsents?.[provider]) return <button type="button" className="fx-btn" disabled={request.busy} onClick={revoke}>{text.revoke}</button>;
  return (
    <button type="button" className="fx-btn" disabled={!usable(provider, providers)} onClick={() => showProviderConsentDialog({ projectId, projectName, provider })}>
      {text.allow}
    </button>
  );
}

/** The OpenRouter key: typed once, kept encrypted by the app, and never shown again. */
function OpenRouterKey({ projectId, saved }: Readonly<{ projectId: string; saved: boolean }>): ReactElement {
  const [key, setKey] = useState('');
  // What this form did, until the state it caused arrives: true after Save, false after Forget.
  const [done, setDone] = useState<boolean | null>(null);
  const { error, busy, run } = useFactoryRequest();
  // The state the request caused has arrived: it speaks for the key again.
  useEffect(() => setDone(null), [saved]);
  const send = async (value: string | null): Promise<void> => {
    if (await run(() => factoryApi().factoryAction(projectId, { op: 'provider-key', provider: 'openrouter', key: value }))) {
      setKey('');
      setDone(value !== null);
    }
  };
  const has = done ?? saved;
  return (
    <Field label="OpenRouter key" hint="Lets OpenCode reach OpenRouter's models. It is kept encrypted by the app, for every project, and is never shown again.">
      <input
        className="settings-input fx-key" type="password" aria-label="OpenRouter key" autoComplete="off" placeholder={has ? 'Replace the saved key' : 'sk-or-...'}
        value={key} onChange={event => setKey(event.target.value)}
      />
      <button type="button" className="fx-btn" disabled={busy || key.trim() === ''} onClick={() => { void send(key.trim()); }}>Save key</button>
      {has ? <button type="button" className="fx-btn" disabled={busy} onClick={() => { void send(null); }}>Forget key</button> : null}
      {has ? <span className="fx-saved" role="status">Saved</span> : null}
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
    </Field>
  );
}

/** The quota line of a provider, when it has one. */
function QuotaLine({ view }: Readonly<{ view: QuotaView | undefined }>): ReactElement | null {
  const line = providerQuotaLine(view);
  return line === null ? null : <span className="fx-provider-line fx-provider-quota">{line}</span>;
}

export function ProviderSection(props: Readonly<SectionProps>): ReactElement {
  const request = useFactoryRequest();
  return (
    <section className="fx-providers" aria-label="Providers">
      <div className="fx-providers-title">Providers</div>
      <Field label="Codex" hint="Runs stages through the Codex CLI. What it reads goes to OpenAI.">
        <span className="fx-provider-line">{codexLine(props.providers)}</span>
        <QuotaLine view={props.quota?.codex} />
        <ConsentButton {...props} provider="codex" request={request} />
      </Field>
      <Field label="OpenCode" hint="Runs stages on the models of OpenRouter and other providers. What it reads goes to the provider of the model.">
        <span className="fx-provider-line">{opencodeLine(props.providers)}</span>
        <QuotaLine view={props.quota?.opencode} />
        <ConsentButton {...props} provider="opencode" request={request} />
      </Field>
      <OpenRouterKey projectId={props.projectId} saved={props.providers?.openrouterKey === true} />
      {request.error === null ? null : <div className="fx-error" role="alert">{request.error}</div>}
    </section>
  );
}
