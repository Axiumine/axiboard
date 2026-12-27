// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chips of the run bar for a provider that is paused (its quota or login failed): 'Codex paused: <reason>'.
import type { ReactElement } from 'react';
import type { FactoryState } from '../../../common/factory/types';
import { providerPauseText } from '../../../../shared/src/factory-run-text';
import { present } from '../../../common/present';

/** The names of `record`, typed as its keys (Object.keys says `string[]`): for a record that holds no others. */
function keysOf<T extends object>(record: T): (keyof T & string)[];
function keysOf(record: object): string[] {
  return Object.keys(record);
}

export function ProviderPauseChips({ state }: Readonly<{ state: FactoryState }>): ReactElement | null {
  const pause = state.providerPause ?? {};
  const paused = keysOf(pause).map((provider) => ({ provider, ...present(pause[provider], 'pause') }));
  if (paused.length === 0) return null;
  return (
    <span className="fx-run-status">
      {paused.map(({ provider, reason, until }) => (
        <span key={provider} className="fx-paused fx-paused-chip" title={until === undefined ? undefined : `Until ${new Date(until).toLocaleString()}`}>
          {providerPauseText(provider, reason)}
        </span>
      ))}
    </span>
  );
}
