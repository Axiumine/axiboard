// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chips of the run bar for a provider that is paused (its quota or login failed): 'Codex paused: <reason>'.
import type { ReactElement } from 'react';
import type { FactoryState, StageProvider } from '../../../common/factory/types';
import { PROVIDER_LABELS } from './labels';

/** Why a provider is paused, and until when (another part of the factory adds `providerPause` to FactoryState). */
export type ProviderPause = Partial<Record<StageProvider, { reason: string; until?: string }>>;

export function ProviderPauseChips({ state }: Readonly<{ state: FactoryState }>): ReactElement | null {
  const pause = (state as FactoryState & { providerPause?: ProviderPause }).providerPause ?? {};
  const paused = Object.entries(pause) as [StageProvider, { reason: string; until?: string }][];
  if (paused.length === 0) return null;
  return (
    <span className="fx-run-status">
      {paused.map(([provider, { reason, until }]) => (
        <span key={provider} className="fx-paused fx-paused-chip" title={until === undefined ? undefined : `Until ${new Date(until).toLocaleString()}`}>
          {PROVIDER_LABELS[provider]} paused: {reason}
        </span>
      ))}
    </span>
  );
}
