// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chips of the run bar for a provider that is paused (its quota or login failed): 'Codex paused: <reason>'.
import type { ReactElement } from 'react';
import type { FactoryState, ProviderPause, StageProvider } from '../../../common/factory/types';
import { PROVIDER_LABELS } from '../../../../shared/src/factory-labels';

export function ProviderPauseChips({ state }: Readonly<{ state: FactoryState }>): ReactElement | null {
  const pause = state.providerPause ?? {};
  const paused = Object.entries(pause) as [StageProvider, ProviderPause][];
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
