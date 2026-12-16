// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Archiving one session: the row's archive button of the project list (helpers.ts) and of the Sessions
// tab (sidebar/sessions/actions.ts) do the same thing, over the page each of them reads.

/** What archiving asks of the page: which terminals run, and the lists to draw again. */
export interface ArchiveEnv {
  readonly activePtyIds: Set<string>;
  pollActiveSessions(): unknown;
  forgetTerminalHistory(sessionId: string): unknown;
  loadProjects(): unknown;
}

/** Archive or unarchive a session. Archiving a live session stops it first. */
export async function toggleSessionArchive(session: { sessionId: string; archived?: number | boolean }, env: ArchiveEnv): Promise<void> {
  const newVal = session.archived ? 0 : 1;
  if (newVal && env.activePtyIds.has(session.sessionId)) {
    await window.api.stopSession(session.sessionId);
    env.pollActiveSessions();
  }
  await window.api.archiveSession(session.sessionId, newVal);
  if (newVal) env.forgetTerminalHistory(session.sessionId);
  session.archived = newVal;
  env.loadProjects();
}
