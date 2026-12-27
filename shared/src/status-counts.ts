// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions in the status bar of the desktop and of the companion on a computer: "13/406 sessions", the running ones out
// of all of them, and what the two numbers are, for the tooltip.

const sessionWord = (count: number): string => `${count} session${count === 1 ? '' : 's'}`;

/** `running` sessions out of `sessions`, the archived ones among them. */
function sessionCounts(running: number, sessions: readonly object[]): { text: string; title: string } {
  const archived = sessions.filter((session) => 'archived' in session && !!session.archived).length;
  return {
    text: `${running}/${sessionWord(sessions.length)}`,
    title: `${running} running out of ${sessionWord(sessions.length)}: ${sessions.length - archived} active, ${archived} archived`,
  };
}

export { sessionCounts };
