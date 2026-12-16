// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import type { CenterAlert } from './center';

// The alert the system cannot show (no permission, or the web build): while
// the app is open, a banner at the top of the screen says it instead
// (components/AttentionToast.tsx).

type AlertBanner = {
  alert: CenterAlert | null;
  /** Show it; a newer alert takes the place of the one shown. */
  show(alert: CenterAlert): void;
  /** Take the banner away; with a session, only if the banner is about it. */
  hide(sessionId?: string): void;
};

export const useAlertBanner = create<AlertBanner>((set, get) => ({
  alert: null,
  show: (alert) => set({ alert }),
  hide: (sessionId) => {
    const shown = get().alert;
    if (shown && (sessionId === undefined || shown.sessionId === sessionId)) set({ alert: null });
  },
}));
