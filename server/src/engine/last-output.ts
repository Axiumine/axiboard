// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each running session wrote last. The desktop app keeps the terminal of a session that died on its own; the
// interface has none of one that is on no screen, so it is handed over here, as the session ends.
import { exitLineOf } from '../link/exit-line';

/** The screen and some history: the error that ended it is at the end. */
export const MOST_CHARS = 128 * 1024;

/** A screen painted again (src/main/hc-pty.ts): it takes the place of all that was kept. */
const REPAINT = '\u001bc';

interface Kept {
  readonly chunks: string[];
  chars: number;
}

/** What the end of a session leaves: its output and why it ended when it died, null when the user ended it. */
type Ended = (sessionId: string, output: string | null) => void;

function wrote(running: Map<string, Kept>, sessionId: string, data: string): void {
  const kept = data === REPAINT ? undefined : running.get(sessionId);
  const now = kept ?? { chunks: [], chars: 0 };
  now.chunks.push(data);
  now.chars += data.length;
  while (now.chars > MOST_CHARS && now.chunks.length > 1) now.chars -= String(now.chunks.shift()).length;
  running.set(sessionId, now);
}

/** A new session says its own id once it runs, and a fork gets another: what it wrote goes with it. */
function renamed(running: Map<string, Kept>, from: string, to: string): void {
  const kept = running.get(from);
  if (!kept) return;
  running.delete(from);
  running.set(to, kept);
}

function exited(running: Map<string, Kept>, sessionId: string, how: readonly unknown[]): string | null {
  const kept = running.get(sessionId);
  running.delete(sessionId);
  const line = exitLineOf(how);
  return kept && line !== null ? `${kept.chunks.join('')}${line}` : null;
}

/** Hears every channel of the engine. */
export function createLastOutput(ended: Ended): (channel: string, args: readonly unknown[]) => void {
  const running = new Map<string, Kept>();
  return (channel, [sessionId, first, ...rest]) => {
    if (typeof sessionId !== 'string') return;
    if (channel === 'terminal-data' && typeof first === 'string') wrote(running, sessionId, first);
    else if (channel === 'process-exited') ended(sessionId, exited(running, sessionId, [first, ...rest]));
    else if ((channel === 'session-detected' || channel === 'session-forked') && typeof first === 'string') renamed(running, sessionId, first);
  };
}
