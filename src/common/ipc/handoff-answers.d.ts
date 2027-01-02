// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** What each session that continues another one is linked to, by its id. */
export type Handoffs = Record<
  string,
  {
    /** The ids it continues, the oldest link first: more than one when the old session changed id. */
    from: string[];
    /** The title of the one it continues, masked. */
    title: string;
  }
>;

/** What the window that continues a session shows and starts with. */
export interface HandoffPlan {
  title: string;
  /** The CLI of the old session. */
  cli: string;
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
  /** Whether the old session is still open. */
  running: boolean;
  /** The part of the first prompt that the user does not change. */
  head: string;
  /** The agent the old session is of, when it can go on: the new one is its by default. */
  agentProfileId?: string;
}

/** What the windows ask of the main process to continue a session (src/main/app/handoff-wiring.ts). */
export interface HandoffApi {
  getHandoffs(): Promise<Handoffs | { error: string }>;
  planHandoff(sessionId: string): Promise<HandoffPlan | { error: string }>;
  /** Writes the copy of the conversation the new session may read: asked before it is started. */
  writeHandoff(sessionId: string): Promise<{ path: string } | { error: string }>;
  onHandoffsChanged: (callback: () => void) => () => void;
}
