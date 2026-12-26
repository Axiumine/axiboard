// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** Until when a session is set aside (ISO), and why, '' for no reason given. */
export interface SetAside {
  until: string;
  note: string;
}

/** What the windows ask of the main process about the sessions set aside until later (src/main/app/session-later-wiring.ts). */
export interface SessionLaterApi {
  /** The sessions set aside now, by id; `isOn` is the switch in Features. */
  getSessionsLater(): Promise<{ isOn: boolean; bySession: Record<string, SetAside> }>;
  /** Sets a session aside, or brings it back now with null. */
  setSessionLater(sessionId: string, later: SetAside | null): Promise<{ ok: true } | { error: string }>;
  onSessionsLaterChanged(callback: () => void): () => void;
}
