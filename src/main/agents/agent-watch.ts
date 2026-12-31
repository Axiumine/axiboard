// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app says of its sessions that changes what is shown of their agents: one ends, works or asks something. The
// windows are told once for a burst of them. And when the lists of sessions change, the context files of the sessions
// that are gone are removed.

const SESSION_EVENTS = new Set(['process-exited', 'cli-busy-state', 'terminal-notification', 'session-detected', 'session-forked']);

const TOLD_AFTER_MS = 500;
/** How often the files are looked over, at most. */
const SWEPT_EVERY_MS = 60_000;

export interface AgentWatchDeps {
  linkOf: (sessionId: string) => { profileId: string } | null;
  /** null: several agents. */
  changed: (profileId: string | null) => void;
  sweep: () => void;
  setTimeout: (run: () => void, ms: number) => unknown;
  log: { error(...args: unknown[]): void };
}

/** A sink of the app's events (broadcast.ts, addSink). */
export function createAgentWatch({ linkOf, changed, sweep, setTimeout: after, log }: AgentWatchDeps): (channel: string, args: unknown[]) => void {
  const waiting = new Set<string>();
  let isSweeping = false;

  const tell = (): void => {
    const only = waiting.size === 1 ? [...waiting][0] : null;
    waiting.clear();
    changed(only ?? null);
  };

  const heard = (sessionId: string): void => {
    const profileId = linkOf(sessionId)?.profileId;
    if (profileId === undefined) return;
    if (waiting.size === 0) after(tell, TOLD_AFTER_MS);
    waiting.add(profileId);
  };

  const sweepLater = (): void => {
    if (isSweeping) return;
    isSweeping = true;
    after(() => {
      isSweeping = false;
      try {
        sweep();
      } catch (err) {
        log.error('[agents] the old context files could not be removed', err);
      }
    }, SWEPT_EVERY_MS);
  };

  return (channel, args) => {
    if (channel === 'projects-changed') sweepLater();
    if (!SESSION_EVENTS.has(channel)) return;
    // session-detected and session-forked name the old id and the new one.
    for (const id of args.slice(0, channel.startsWith('session-') ? 2 : 1)) if (typeof id === 'string') heard(id);
  };
}
