// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the user started a session from, when not from the app's window. The
// database keeps it where the id of the session that started another goes, as
// for the apps outside Axiboard (client-id.ts): "user:<origin>", which no
// session ever has. Such a session is still the user's own: whoever asks which
// session or app started it is told none (starterIdOf).

type SessionOrigin = 'phone' | 'voice' | 'terminal';

const PREFIX = 'user:';

const WORDS: Record<SessionOrigin, { name: string; how: string }> = {
  phone: { name: 'phone', how: 'from the phone' },
  voice: { name: 'voice', how: 'by voice' },
  // Axiboard Server's interface (server/), which calls the engine as a phone does.
  terminal: { name: 'terminal', how: 'from the terminal' },
};

const isOrigin = (value: unknown): value is SessionOrigin => value === 'phone' || value === 'voice' || value === 'terminal';

const originId = (origin: SessionOrigin): string => `${PREFIX}${origin}`;

/** Where the user started a session from, by what is kept of who started it; null when a session or an app did, or the window. */
function originOf(launchedBy: unknown): SessionOrigin | null {
  const origin = typeof launchedBy === 'string' && launchedBy.startsWith(PREFIX) ? launchedBy.slice(PREFIX.length) : null;
  return isOrigin(origin) ? origin : null;
}

/** What it is called on a session's row, and after "Started"; null for one this app does not know, which a newer one may send. */
const originWords = (origin: unknown): { name: string; how: string } | null => (isOrigin(origin) ? WORDS[origin] : null);

/** The session, or the app outside Axiboard, that started a session; null for one the user started, from wherever. */
const starterIdOf = (launchedBy: string | null | undefined): string | null => (launchedBy && !launchedBy.startsWith(PREFIX) ? launchedBy : null);

export type { SessionOrigin };

export { isOrigin, originId, originOf, originWords, starterIdOf };
