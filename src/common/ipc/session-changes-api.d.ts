// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** A change a session made with its tools, as the window shows it. */
export interface SessionChangeRow {
  id: number;
  at: number;
  /** What was done, to what. */
  what: string;
  /** The values before and after, a line each; none before for something added. */
  before: string[];
  after: string[];
  canUndo: boolean;
  undoneAt: number | null;
}

export type UndoAnswer = { ok: true } | { ok: false; error: string };

/** What open_in_axiboard asks the main window to go to. */
export type OpenInAppRequest =
  | { kind: 'session'; sessionId: string }
  | { kind: 'project_tab'; projectId: string; tab: string };

/** The part of window.api for what sessions change and show (src/main/ipc/session-changes.ts). */
export interface SessionChangesApi {
  getChangedSessions(): Promise<string[]>;
  getSessionChanges(sessionId: string): Promise<SessionChangeRow[]>;
  undoSessionChange(sessionId: string, changeId: number): Promise<UndoAnswer>;
  onSessionChangesChanged: (callback: (sessionIds: string[]) => void) => () => void;
  onOpenInApp: (callback: (request: OpenInAppRequest) => void) => () => void;
}
