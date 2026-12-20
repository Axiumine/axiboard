// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which providers a stage may be set to: one that is on this computer and that the project agreed to, and for the build only the ones that can build.
import { capabilitiesOf } from './factory-capabilities';
import type { FactorySettings, ProviderStage, ProviderStatus, StageProvider } from './factory-types';
import { PROVIDER_ORDER } from './factory-labels';

interface ProviderChoice {
  provider: StageProvider;
  /** Why it is not offered; undefined when it is. */
  reason?: string;
}

/** Why Codex cannot run a stage here, or undefined when it can. */
function codexReason(status: ProviderStatus | undefined): string | undefined {
  if (status === undefined) return 'Not read from this computer yet';
  if (!status.codex.available) return 'Codex is not installed on this computer';
  return status.codex.supported ? undefined : (status.codex.why ?? 'This version of Codex cannot run stages here');
}

/** Why OpenCode cannot run `stage`, or undefined when it can. */
function opencodeReason(stage: ProviderStage, status: ProviderStatus | undefined): string | undefined {
  if (stage === 'build' && !capabilitiesOf('opencode').canCommit) return 'The OpenCode builder is not ready yet';
  if (status === undefined) return 'Not read from this computer yet';
  return status.opencode.available ? undefined : 'OpenCode is not installed on this computer';
}

const NO_CONSENT: Readonly<Record<'codex' | 'opencode', string>> = {
  codex: 'Allow Codex for this project first, in the Providers section',
  opencode: 'Allow OpenCode for this project first, in the Providers section',
};

/** The providers for `stage`, each with the reason it is not offered; OpenCode is not even listed until the project offers it. */
function providerChoices(stage: ProviderStage, settings: FactorySettings, status: ProviderStatus | undefined): ProviderChoice[] {
  return PROVIDER_ORDER.filter((provider) => provider !== 'opencode' || settings.opencodeOffered === true).map((provider): ProviderChoice => {
    if (provider === 'claude') return { provider };
    const missing = provider === 'codex' ? codexReason(status) : opencodeReason(stage, status);
    const reason = missing ?? (settings.providerConsents?.[provider] ? undefined : NO_CONSENT[provider]);
    return reason === undefined ? { provider } : { provider, reason };
  });
}

export { providerChoices };
export type { ProviderChoice };
