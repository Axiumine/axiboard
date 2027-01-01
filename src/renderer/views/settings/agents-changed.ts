// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agents of the catalog the user changed, for the list and for Restore defaults of Settings › Agents & Squads.
import { ObservableValue } from '../../state/observable';

/** The ids of their profiles. */
export const changedAgents = new ObservableValue<readonly string[]>([]);

/** What cannot be read is not said to be changed. */
export async function loadChangedAgents(): Promise<void> {
  const ids = await window.api.getChangedAgents().catch(() => []);
  changedAgents.set(Array.isArray(ids) ? ids : []);
}
