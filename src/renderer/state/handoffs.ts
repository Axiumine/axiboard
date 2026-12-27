// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that continue another one (src/main/app/handoff-wiring.ts), kept
// in the page so that a row's chip and its menu can be drawn without waiting.
import type { Handoffs } from '../../common/ipc/handoff-answers';
import { ObservableValue } from './observable';

export const handoffs = new ObservableValue<Handoffs>({});

/** What `sessionId` continues, when it continues another session. */
export function linkOf(sessionId: string): Handoffs[string] | undefined {
  return handoffs.get()[sessionId];
}

/** Reads the links now and at each change, and calls `redraw` once they are here. */
export function followHandoffs(redraw: () => void): void {
  const load = async (): Promise<void> => {
    try {
      const answer = await window.api.getHandoffs();
      if ('error' in answer) return;
      handoffs.set(answer);
      redraw();
    } catch {
      /* the links stay */
    }
  };
  window.api.onHandoffsChanged(() => {
    void load();
  });
  void load();
}
