// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether “Needs you” is folded to its title. Kept across restarts: what waits stays counted there.
import { ObservableValue } from '../../state/observable';

const KEY = 'sidebar.needs-folded';

function saved(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    // Storage that refuses: open, as at first.
    return false;
  }
}

export const needsFolded = new ObservableValue(saved());

export function setNeedsFolded(isFolded: boolean): void {
  needsFolded.set(isFolded);
  try {
    localStorage.setItem(KEY, isFolded ? '1' : '0');
  } catch {
    // Storage that refuses: the choice holds until the window closes.
  }
}
